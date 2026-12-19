// Bucket policy statements (FR-B01) in JSON, Terraform and CloudFormation, each judged by itself: a
// statement next to it never decides for it (N226). Each is open, not open, or not known, with the
// reason; not known is reported as not checked.

/** Where each bracket closes and which one holds it. Only " quotes, and a string ends with its line. */
export function brackets(text) {
  const ends = new Map(); const opens = []; const stack = []; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') i++; else if (c === '"' || c === '\n') q = false; continue; }
    if (c === '"') q = true;
    else if (c === '{' || c === '[' || c === '(') stack.push(opens.push({ at: i, parent: stack.at(-1) ?? -1, end: text.length }) - 1);
    else if ((c === '}' || c === ']' || c === ')') && stack.length) { const o = opens[stack.pop()]; o.end = i; ends.set(o.at, i); }
  }
  return { ends, opens };
}
// The innermost { that holds `at`, as an index of opens, or -1.
function holder(text, opens, at) {
  let lo = -1; let hi = opens.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (opens[mid].at < at) lo = mid; else hi = mid; }
  while (lo >= 0 && (opens[lo].end < at || text[opens[lo].at] !== '{')) lo = opens[lo].parent;
  return lo;
}

/**
 * The lines of the YAML mapping that holds the key at `at`: [from, to]. Its lines share the key's
 * column, or sit deeper; a list item's dash starts it.
 */
export function yamlMapping(text, at) {
  const lineStart = (i) => text.lastIndexOf('\n', i - 1) + 1;
  const keyColumn = (line) => /^[ \t]*(?:-[ \t]+)*/.exec(line)[0].length;
  const start = lineStart(at); const column = keyColumn(text.slice(start, at + 1));
  const dashed = (line) => /^[ \t]*-[ \t]/.test(line);
  const own = (i) => { const e = text.indexOf('\n', i); return text.slice(i, e < 0 ? text.length : e); };
  let from = start;
  while (from > 0 && !(dashed(own(from)) && keyColumn(own(from)) === column)) {
    const p = lineStart(from - 1); const l = own(p);
    if (l.trim() && keyColumn(l) < column) break;
    from = p;
  }
  let to = start;
  for (;;) {
    const e = text.indexOf('\n', to); if (e < 0) { to = text.length; break; }
    to = e + 1; const l = own(to);
    if (!l.trim()) continue;
    const indent = /^[ \t]*/.exec(l)[0].length;
    if (indent < column && !(dashed(l) && indent >= column)) break;
  }
  return [from, to];
}

// The text of one key's value in a statement: up to the next key beside it.
function value(text, kind, key) {
  const m = new RegExp(`(?<![\\w-])["']?${key}["']?\\s*[:=]\\s*`).exec(text); if (!m) return undefined;
  const from = m.index + m[0].length; const c = text[from];
  if (c === '{' || c === '[') { const end = brackets(text.slice(from)).ends.get(0); return text.slice(from, end === undefined ? text.length : from + end + 1); }
  const line = /^[^\n]*/.exec(text.slice(from))[0];
  if (kind !== 'yaml') return /^"(?:[^"\\\n]|\\.)*"/.exec(line)?.[0] ?? line;
  if (text.lastIndexOf('{', m.index) >= 0 && line.includes(',')) return line.split(',')[0]; // a flow mapping
  const at = m.index + (/^["']/.test(m[0]) ? 1 : 0); const column = at - (text.lastIndexOf('\n', at - 1) + 1);
  let out = m[0].includes('\n') ? '' : line; let i = from + line.length;
  if (m[0].includes('\n')) { i = text.lastIndexOf('\n', from); }
  while (i < text.length) {
    const e = text.indexOf('\n', i + 1); const l = text.slice(i + 1, e < 0 ? text.length : e); const indent = /^[ \t]*/.exec(l)[0].length;
    if (l.trim() && (indent < column - (/^["']/.test(m[0]) ? 1 : 0) || (indent === column - (/^["']/.test(m[0]) ? 1 : 0) && !/^\s*-/.test(l)))) break;
    out += `\n${l}`; if (e < 0) break; i = e;
  }
  return out;
}

const VARIABLE = /\b(?:var|local|each|data|module)\s*\.|!(?:Ref|Sub|If|ImportValue)\b|"(?:Ref|Fn::\w+)"\s*:/;
const bare = (v) => v.replace(/"(?:[^"\\\n]|\\.)*"|'[^'\n]*'/g, '""');
const words = (v) => [...v.matchAll(/[\w:*?-]{1,100}/g)].map((m) => m[0]);
// Does an action name with * and ? cover `name`?
function covers(pattern, name) {
  const p = pattern.toLowerCase(); const n = name.toLowerCase(); let row = Array(n.length + 1).fill(false); row[0] = true;
  for (const c of p) { const next = Array(n.length + 1).fill(false); if (c === '*') { let any = false; for (let j = 0; j <= n.length; j++) { any ||= row[j]; next[j] = any; } } else for (let j = 1; j <= n.length; j++) next[j] = row[j - 1] && (c === '?' || c === n[j - 1]); row = next; }
  return row[n.length];
}
const READS = ['s3:GetObject', 's3:GetObjectVersion'];
const S3 = /arn:[\w-]+:s3:::|aws_s3_bucket|\bs3:[A-Za-z*]/;
// Conditions that say how the request is made and not who makes it.
const NOT_WHO = new Set(['aws:securetransport', 's3:tlsversion', 's3:signatureversion']);

// One statement: 'open', null (not open), or {unknown: why}.
function judge({ effect, principal, notPrincipal, action, notAction, condition }, whole) {
  if (effect !== undefined && /^\s*["']?Deny\b/i.test(effect)) return null;
  const who = principal ?? notPrincipal ?? ''; const doubts = [];
  const everyone = notPrincipal !== undefined || /(?:^|[\s[{,:=])(["']?)\*\1(?=[\s,\]}]|$)/.test(who);
  if (!everyone) { if (!VARIABLE.test(bare(who)) || !/^\s*(?:\[\s*)?(?:(?:var|local|each)\s*\.|!(?:Ref|If|ImportValue)\b)|(?:AWS|identifiers)["']?\s*[:=]\s*(?:\[\s*)?(?:var|local|each)\s*\./.test(who)) return null; doubts.push('who it applies to comes from a variable'); }
  if (notAction !== undefined) { if (!S3.test(whole)) return null; doubts.push('it allows everything except a list of actions'); } else {
    const reads = words(action ?? '').some((w) => (w === '*' ? S3.test(whole) : /^s3:/i.test(w)) && READS.some((r) => covers(w, r)));
    if (!reads) { if (!VARIABLE.test(bare(action ?? '')) || !S3.test(whole)) return null; doubts.push('its actions come from a variable'); }
  }
  if (effect !== undefined && !/^\s*["']?Allow\b/i.test(effect)) doubts.push('its effect comes from a variable');
  if (condition !== undefined) {
    const keys = [...condition.matchAll(/\b(?:aws|s3):[\w-]+/gi)].map((m) => m[0].toLowerCase());
    if (!keys.length || keys.some((k) => !NOT_WHO.has(k))) doubts.push(`a Condition${keys.length ? ` (${[...new Set(keys)].slice(0, 3).join(', ')})` : ''} may limit who can read`);
  }
  return doubts.length ? { unknown: doubts.join('; ') } : 'open';
}

/** Statements that let anyone read a bucket: hits {at, evidence, notChecked?}. */
export function bucketPolicies(text, kind, spend) {
  const out = []; if (!/s3/i.test(text)) return out;
  const { opens } = brackets(text); const seen = new Set();
  const add = (at, verdict, evidence) => { if (verdict) out.push(verdict === 'open' ? { at, evidence } : { at, evidence, notChecked: `a bucket policy statement, but ${verdict.unknown}` }); };
  for (const m of text.matchAll(/(?<![\w\\-])["']?(Not)?Principal["']?\s*[:=]/g)) {
    const h = holder(text, opens, m.index); let from; let to;
    if (kind !== 'yaml' || (h >= 0 && text.slice(opens[h].at, m.index).search(/["']?(?:Effect|Action|Principal|Sid|Resource)\b|^\{\s*$/) >= 0)) { if (h < 0) continue; from = opens[h].at + 1; to = opens[h].end; } else [from, to] = yamlMapping(text, m.index + (/^["']/.test(m[0]) ? 1 : 0));
    if (!spend(to - from, m.index)) break;
    if (seen.has(from)) continue; seen.add(from);
    const s = text.slice(from, to); const get = (key) => value(s, kind, key);
    const st = { effect: get('Effect'), principal: get('Principal'), notPrincipal: get('NotPrincipal'), action: get('Action'), notAction: get('NotAction'), condition: get('Condition') };
    if (st.effect === undefined) continue; // not a statement
    add(m.index, judge(st, s), `Effect Allow, ${m[0]} ${(st.principal ?? st.notPrincipal).replace(/\s+/g, ' ').trim()}, ${(st.action ?? st.notAction ?? '').replace(/\s+/g, ' ').trim()}`);
  }
  if (kind !== 'yaml') for (const m of text.matchAll(/\\"(?:Not)?Principal\\"(?:\s|\\n)*:(?:\s|\\n)*(?:\\"\*|\{[^{}]{0,200}\\"\*)/g)) add(m.index, { unknown: 'it is written as text inside a string, which scan does not read' }, 'Principal * in a policy written as text');
  if (kind === 'terraform') for (const m of text.matchAll(/\b(?:not_)?principals\s*\{/g)) { // data "aws_iam_policy_document"
    const h = holder(text, opens, m.index); if (h < 0 || seen.has(opens[h].at)) continue; seen.add(opens[h].at);
    const from = opens[h].at + 1; const to = opens[h].end; if (!spend(to - from, m.index)) break;
    const s = text.slice(from, to); const each = [...s.matchAll(/\bprincipals\s*\{([^{}]*)\}/g)].map((p) => p[1]).join('\n');
    const condition = [...s.matchAll(/\bcondition\s*\{([^{}]*)\}?/g)].map((c) => c[1]).join('\n');
    const st = { effect: value(s, kind, 'effect'), principal: each, notPrincipal: /\bnot_principals\s*\{/.test(s) ? '*' : undefined, action: value(s, kind, 'actions'), notAction: value(s, kind, 'not_actions'), condition: /\bcondition\s*["{]|"condition"/.test(s) ? condition : undefined };
    add(m.index, judge(st, s), `policy document statement for ${each.replace(/\s+/g, ' ').trim() || 'everyone but a list'}, ${(st.action ?? st.notAction ?? '').replace(/\s+/g, ' ').trim()}`);
  }
  return out;
}
