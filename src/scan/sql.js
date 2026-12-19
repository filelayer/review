// The Supabase storage statements of a SQL file: policies on storage.objects (FR-B05) and buckets
// made public (FR-B04). It follows how PostgreSQL delimits things (strings, quoted names, comments,
// dollar quotes, parentheses) and gives each statement one of three answers: open, safe, or unknown
// with the reason. Unknown is reported as not checked: a statement about storage that this file
// cannot read never passes in silence (N222, N223).

const cut = (s, n) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const PART = '(?:"[^"]*"|[\\w$%]+)';
const TABLE = `(${PART}(?:\\s*\\.\\s*${PART})?)`;
const EVERY_ROLE = new Set(['public', 'anon', 'authenticated', 'current_user', 'session_user', 'current_role', 'authenticator']);
const SERVICE = new Set(['service_role', 'postgres', 'supabase_admin', 'supabase_storage_admin', 'dashboard_user']);

/**
 * Two views of the file, both its length with newlines kept: `text` without comments, and `mask`,
 * where the inside of every string is blank too, and ; ( ) [ ] , in a quoted name are _, so that those
 * left delimit something.
 */
export function sqlViews(src) {
  const tags = new Map(); // where each $tag$ appears, to find its pair without searching again
  for (const m of src.matchAll(/\$(?:[A-Za-z_]\w*)?\$/g)) { if (!tags.has(m[0])) tags.set(m[0], []); tags.get(m[0]).push(m.index); }
  const text = []; const mask = [];
  const put = (s, m = s) => { text.push(s); mask.push(m); };
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  // Dollar-quoted bodies are read as code. A string opened inside one cannot end outside it.
  const bodies = [{ end: src.length, tag: '', unclosed: false }];
  let i = 0; let noComment = false;
  while (i < src.length) {
    const body = bodies[bodies.length - 1];
    if (bodies.length > 1 && i >= body.end) { put(body.tag); i = body.end + body.tag.length; bodies.pop(); continue; }
    const c = src[i];
    if (c === '-' && src[i + 1] === '-') { let e = src.indexOf('\n', i); if (e < 0) e = src.length; e = Math.min(e, body.end); put(blank(src.slice(i, e))); i = e; continue; }
    if (c === '/' && src[i + 1] === '*' && !noComment) {
      const re = /\/\*|\*\//g; re.lastIndex = i; let depth = 0; let m; // they nest in PostgreSQL
      while ((m = re.exec(src))) { depth += m[0] === '/*' ? 1 : -1; if (!depth) break; }
      if (!m) { noComment = true; put(c); i++; continue; } // never closed: hide nothing
      const e = m.index + 2; put(blank(src.slice(i, e))); i = e; while (bodies.length > 1 && bodies[bodies.length - 1].end < i) bodies.pop(); continue;
    }
    if (c === '"') { let e = src.indexOf('"', i + 1); e = e < 0 || e >= body.end ? i + 1 : e + 1; put(src.slice(i, e), e > i + 1 ? src.slice(i, e).replace(/[;()[\],]/g, '_') : c); i = e; continue; }
    if (c === "'" && !body.unclosed) {
      const escapes = /[eE]/.test(src[i - 1] ?? '') && !/[\w$]/.test(src[i - 2] ?? ' ');
      let e = i + 1;
      for (; e < body.end; e++) { if (escapes && src[e] === '\\') { e++; continue; } if (src[e] === "'") { if (src[e + 1] === "'" && e + 1 < body.end) { e++; continue; } break; } }
      if (e >= body.end) { body.unclosed = true; put(c); i++; continue; } // an apostrophe, not a string
      put(src.slice(i, e + 1), `'${blank(src.slice(i + 1, e))}'`); i = e + 1; continue;
    }
    if (c === '$') {
      const tag = /^\$(?:[A-Za-z_]\w{0,62})?\$/.exec(src.slice(i, i + 65))?.[0];
      const at = tag && tags.get(tag); const next = at && at[after(at, i)];
      if (next !== undefined && next < body.end) { put(tag); i += tag.length; bodies.push({ end: next, tag, unclosed: false }); continue; }
    }
    let e = i + 1; while (e < body.end && !/['"$\-/]/.test(src[e])) e++;
    put(src.slice(i, e)); i = e;
  }
  return { text: text.join(''), mask: mask.join('') };
}
function after(list, at) { let lo = 0; let hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] <= at) lo = mid + 1; else hi = mid; } return lo; }

/**
 * Every statement that starts with `verb` and whose `head` (a pattern ending in TABLE) names the
 * storage table: {m, at, head, which, text, mask}, the last two from the head to the statement's end.
 * `which` is 'dynamic' when the statement is put together at run time and mentions the table.
 */
function* statements({ text, mask }, verb, head, table) {
  const inPath = pathHasStorage(text); const semicolon = new Map(); let from = 0;
  const endOf = (view, at) => { let e = semicolon.get(view) ?? -1; if (e < at) { e = view.indexOf(';', at); if (e < 0) e = view.length; semicolon.set(view, e); } return e; };
  const named = new RegExp(`\\b${table}\\b`, 'i');
  const mentions = (t) => { const at = t.search(/\bstorage\b/i); return at >= 0 && named.test(t.slice(at)); };
  for (const m of text.matchAll(verb)) {
    if (m.index < from) continue;
    const inString = /\s/.test(mask[m.index]); // EXECUTE 'create policy ...', read as code; '' is an empty string there
    const view = inString ? text : mask; const start = m.index + m[0].length;
    const all = endOf(view, m.index); let end = all;
    if (inString) { const q = mask.indexOf("'", m.index); if (q >= 0 && q < end) end = q; }
    const h = head.exec(text.slice(start, Math.min(end, start + 1000)));
    const which = h ? isStorage(h[1], table, inPath) : 'dynamic';
    if (which === 'no') continue;
    if (which === 'dynamic') { if (mentions(text.slice(m.index, Math.min(all, m.index + 5000)))) yield { m, at: m.index, which }; continue; }
    const body = start + h[0].length; from = end;
    yield { m, at: m.index, which, body, text: text.slice(body, end), mask: view.slice(body, end), shown: cut(text.slice(m.index, end), 90) };
  }
}

const unquote = (s) => s.replace(/"(\w+)"/g, '$1');
// The same for both views of a text: only where the mask shows a name, not inside a string.
function unquoteBoth(text, mask) {
  const t = []; const k = []; let from = 0;
  for (const m of mask.matchAll(/"(\w+)"/g)) { const end = m.index + m[0].length; t.push(text.slice(from, m.index), m[1]); k.push(mask.slice(from, m.index), m[1]); from = end; }
  return [t.join('') + text.slice(from), k.join('') + mask.slice(from)];
}
// Is `name`, as written, the storage table? 'yes', 'no', or 'dynamic' when the name is built at run time.
function isStorage(name, table, inPath) {
  const parts = name.split('.').map((p) => p.trim()).map((p) => (p.startsWith('"') ? p.slice(1, -1) : p.toLowerCase()));
  if (parts.some((p) => p.includes('%'))) return 'dynamic';
  if (parts.length === 1) return inPath && parts[0] === table ? 'yes' : 'no';
  return parts[0] === 'storage' && parts[1] === table ? 'yes' : 'no';
}
const pathHasStorage = (text) => { for (const m of text.matchAll(/\bsearch_path\b([^;]{0,300})/gi)) if (/\bstorage\b/i.test(m[1])) return true; return false; };

// The parts of `text` between separators that stand outside parentheses and brackets, read on its mask.
function split(text, mask, separator) {
  const parts = []; let depth = 0; let start = 0; const re = new RegExp(`[()[\\]]|"[^"]*"|${separator}`, 'gi');
  for (const m of mask.matchAll(re)) {
    if (m[0] === '(' || m[0] === '[') depth++; else if (m[0] === ')' || m[0] === ']') depth--; else if (m[0][0] === '"') continue;
    else if (depth === 0) { parts.push([text.slice(start, m.index), mask.slice(start, m.index)]); start = m.index + m[0].length; }
  }
  parts.push([text.slice(start), mask.slice(start)]);
  return parts;
}
// Where the parenthesis at `open` closes, or -1.
function closes(mask, open) {
  let depth = 0; const re = /[()]|"[^"]*"/g; re.lastIndex = open;
  for (let m; (m = re.exec(mask));) { if (m[0] === '(') depth++; else if (m[0] === ')' && --depth === 0) return m.index; }
  return -1;
}

const LONGEST = 20_000;
// A part that speaks of the user and of nothing else, with no value that picks one out: it is true for
// anyone signed in. auth.jwt() ->> 'role' = 'authenticated', coalesce(auth.uid()::text, '') <> ''.
// A column (name) ties it. A claim or setting scan does not know (is_admin) ties it when it is used as
// a yes or no that is not turned around; in any other use scan cannot tell. A value that almost everyone
// has (aal1, the email provider, like '%'), or being other than one value, picks nobody out.
const SQL_WORDS = new Set('is not null true false and or in like ilike select as where distinct any all some array'.split(' '));
const EVERYONES = /^(?:role|aud|sub|email|iss|exp|iat|session_id|aal|amr|is_anonymous|phone|email_verified|phone_verified|providers?|\{\s*app_metadata\s*,\s*providers?\s*\}|request\.jwt\.claims?(?:\.(?:role|aud|sub|email))?)$/i;
const TYPE = '(?:text|uuid|varchar|character\\s+varying|json|jsonb|name|int|integer|bigint|boolean|bool)\\b(?:\\s*\\[\\s*\\])?';
const CASTS = new RegExp(`::\\s*${TYPE}|\\bas\\s+${TYPE}(?=\\s*\\))`, 'gi');
const NOBODY = /^(?:authenticated|anon|true|false|t|f|[01]|[%_@.\s]*)$/i;
const OTHER_THAN = /<>|!=|!~|\bis\s+distinct\s+from\b|\bnot\s+(?:in|i?like)\b/i;
const TURNED = /\bnot\b|\bis\s+false\b|\bnull\b|,\s*'?true\b|(?:[^<>!]=|\bnot\s+distinct\s+from)\s*'?false\b|\bfalse'?\s*=|(?:<>|!=|\bis\s+distinct\s+from)\s*'?true\b|\bin\s*\([^()]*\bfalse\b/i;
function aboutTheUser(text) {
  const unknown = new Set(); let provider = false;
  const claim = (_, key) => { if (!EVERYONES.test(key)) unknown.add(key); if (/\bproviders?\b/i.test(key)) provider = true; return ' '; };
  const rest = text.replace(CASTS, ' ').replace(/->\s*'app_metadata'\s*(?=->>?\s*'providers?')/gi, ' ').replace(/->>?\s*'([^']*)'/g, claim).replace(/\bcurrent_setting\s*\(\s*'([^']*)'[^()]*\)/gi, claim)
    .replace(/#>>?\s*'([^']*)'/g, claim).replace(/\bauth\s*\.\s*(?:uid|jwt|role|email)\s*\(\s*\)/gi, ' ');
  const word = (m) => m[0].replace(/\s*\($/, '').toLowerCase(); const bare = rest.replace(/'[^']*'/g, ' ');
  if (![...bare.matchAll(/[a-z_]\w*(\s*\()?/gi)].every((m) => SQL_WORDS.has(word(m)) || word(m) === 'from' || (m[1] && PG_FUNCTIONS.has(word(m))))) return 'tied'; // a column, or a function
  const values = [...rest.matchAll(/'([^']*)'/g)].map((m) => m[1].trim());
  const other = OTHER_THAN.test(bare); const equal = /(?:^|[^<>!])=|(?<!\bnot\s{1,9})\b(?:in|i?like)\b|\bnot\s+distinct\s+from\b/i.test(bare);
  const turned = /^[\s(]*not\b/i.test(bare); const picks = other && equal ? true : other === turned; // is it compared with a value, or with all but one?
  const levels = new Set(values.filter((v) => /^aal[12]$/i.test(v)).map((v) => v.at(-1)));
  if (levels.size === 1 && levels.has('2') === picks) return 'tied'; // asks for a second factor
  const named = values.filter((v) => !NOBODY.test(v) && !/^aal[12]$/i.test(v) && !(provider && !/^sso\b/i.test(v)));
  if (named.length && picks) return 'tied'; // compared with one value
  if (!unknown.size) return 'open';
  const plain = text.replace(/\bcurrent_setting\s*\([^()]*\)/gi, ' ');
  const yes = !named.length && (/::\s*bool(?:ean)?\b|\bas\s+bool(?:ean)?\b/i.test(text) || values.some((v) => /^(?:true|t|1)$/i.test(v))) && !TURNED.test(plain);
  return yes ? 'tied' : { unknown: `it uses ${[...unknown].slice(0, 3).join(', ')} from the token or a setting, and scan does not know who has it` };
}

// user_metadata (raw_user_meta_data in auth.users) is what users write about themselves with
// supabase.auth.updateUser(), so a part that rests on it lets in anyone who writes the right value.
const OWN_WORDS = /\bauth\s*\.\s*jwt\s*\(\s*\)(?:\s*\)){0,3}\s*(?:->>?\s*'user_metadata'(?:\s*->>?\s*(?:'[^']*'|\d+))*|#>>?\s*'\{\s*user_metadata\b[^']*')/gi;
function restsOnOwnWords(text) {
  if (/'(?:\{\s*)?user_metadata\b/i.test(text)) {
    const rest = text.replace(OWN_WORDS, ' '); // a query that also looks for the user is still a check
    return !(/\bauth\s*\.\s*uid\s*\(/i.test(rest) && aboutTheUser(rest) === 'tied');
  }
  if (!/\braw_user_meta_data\b/i.test(text) || /\braw_app_meta_data\b|\bjoin\b/i.test(text)) return false;
  const from = [...text.matchAll(/\bfrom\s+([\w.]+)/gi)]; return from.length > 0 && from.every((m) => /^auth\.users$/i.test(m[1]));
}

// Does a condition tie the row to the user? 'tied', 'open', or {unknown: why}.
function judge(text, mask, depth = 0) {
  if (depth > 20 || text.length > LONGEST) return { unknown: 'the condition is too long or too nested to read' };
  for (let layers = 0; layers < 20; layers++) { // the parentheses around all of it
    const a = /^\s*\(/.exec(mask); if (!a) break;
    const end = closes(mask, a[0].length - 1); if (end < 0 || mask.slice(end + 1).trim()) break;
    text = text.slice(a[0].length, end); mask = mask.slice(a[0].length, end);
  }
  if (/^\s*\(/.test(mask) && closes(mask, mask.indexOf('(')) === mask.trimEnd().length - 1) return { unknown: 'the condition is too nested to read' };
  const whole = /\bcase\b/i.test(mask);
  const either = whole ? [] : split(text, mask, '\\bor\\b');
  if (either.length > 1) {
    const r = either.map(([t, m]) => judge(t, m, depth + 1));
    if (r.includes('editable')) return 'editable'; // the other side does not matter: anyone can meet this one
    if (r.every((x) => x === 'tied')) return 'tied';
    if (r.every((x) => x === 'open')) return 'open';
    return r.find((x) => x.unknown) ?? { unknown: 'one side of an OR does not check the user' };
  }
  const both = whole ? [] : split(text, mask, '\\band\\b');
  if (both.length > 1) {
    const r = both.map(([t, m]) => judge(t, m, depth + 1));
    return r.includes('tied') ? 'tied' : r.find((x) => x.unknown) ?? (r.includes('editable') ? 'editable' : 'open');
  }
  const ties = /\bauth\s*\.\s*(uid|jwt)\s*\(|\bcurrent_setting\s*\(|\bauth\s*\.\s*role\s*\(\s*\)\s*(?:=|<>|!=)\s*'service_role'|\bowner(_id)?\s*=/i.test(text);
  if (whole) return { unknown: 'it uses CASE' };
  if (restsOnOwnWords(text)) return 'editable';
  if (ties) return aboutTheUser(text);
  const calls = projectFunctionCalls(text);
  if (calls.length) return { unknown: calls.join(', '), calls };
  if (/\b(?:foldername|filename)\s*\(/i.test(text)) return { unknown: 'a folder or file name that is not the user\'s id' };
  if (/\bselect\b/i.test(text)) return { unknown: 'a query on another table that does not name the user, so it depends on the policies of that table' };
  return 'open';
}
// "auth.uid() is not null" and "auth.role() = 'authenticated'" say only that someone is signed in.
const SIGNED_IN = /(?:\(\s*){0,4}(?:select\s+)?auth\s*\.\s*(?:uid|jwt|role)\s*\(\s*\)(?:\s+as\s+\w+)?(?:\s*\)){0,4}(?:\s+is\s+(?:not\s+)?null|(?:\s*::\s*text)?\s*=\s*'(?:authenticated|anon)'(?:\s*::\s*text)?)/gi;
function condition(text, mask) {
  if (text.length > LONGEST) return judge(text, mask);
  let [s, m] = unquoteBoth(text, mask);
  for (const hit of [...s.matchAll(SIGNED_IN)].reverse()) {
    // Keep the parentheses balanced: put back the ones the expression opened or closed beyond its own.
    const opens = hit[0].split('(').length; const ends = hit[0].split(')').length;
    const put = opens > ends ? `${'('.repeat(opens - ends)}true` : `true${')'.repeat(ends - opens)}`;
    s = s.slice(0, hit.index) + put + s.slice(hit.index + hit[0].length); m = m.slice(0, hit.index) + put + m.slice(hit.index + hit[0].length);
  }
  return judge(s, m);
}

/** Policies on storage.objects: hits {at, evidence, notChecked?}. */
export function storagePolicies(views) {
  const out = [];
  const unknown = (at, evidence, why) => out.push({ at, evidence, notChecked: why });
  const POLICY = new RegExp(`^\\s*(?:if\\s+(?:not\\s+)?exists\\s+)?(?:"(?:[^"]|"")*"|[^\\s"(;]+)\\s*\\bon\\s+(?:only\\s+)?${TABLE}`, 'i');
  for (const s of statements(views, /\b(create|alter)\s+policy\b/gi, POLICY, 'objects')) {
    if (s.which === 'dynamic') { unknown(s.at, 'a policy on storage.objects built at run time', 'the statement is put together at run time, so scan cannot read what it allows'); continue; }
    const { text, mask } = s;
    const clauses = {}; let first = text.length; let pos = 0; // using (...) and with check (...)
    for (let m; (m = /\b(using|with\s+check)\s*\(/i.exec(mask.slice(pos)));) {
      const open = pos + m.index + m[0].length - 1; const end = closes(mask, open);
      first = Math.min(first, pos + m.index);
      clauses[/^using/i.test(m[1]) ? 'using' : 'check'] = condition(text.slice(open + 1, end < 0 ? text.length : end), mask.slice(open + 1, end < 0 ? text.length : end));
      if (end < 0 || (clauses.using && clauses.check)) break; pos = end + 1;
    }
    const before = unquote(text.slice(0, first));
    const roles = (/\bto\s+([\w$]+(?:\s*,\s*[\w$]+)*)/i.exec(before)?.[1] ?? '').toLowerCase().split(',').map((r) => r.trim()).filter(Boolean);
    const alter = /alter/i.test(s.m[1]);
    if (alter && /^\s*rename\b/i.test(before)) continue;
    if (roles.length && roles.every((r) => SERVICE.has(r))) continue;
    if (/\bas\s+restrictive\b/i.test(before)) continue; // it can only take access away
    if (!clauses.using && !clauses.check) { if (alter && roles.length) unknown(s.at, 'alter policy on storage.objects changes who it applies to', 'the condition is in another statement, so scan cannot tell what these roles may now reach'); continue; } // without a condition it allows nothing
    const command = alter ? 'all' : (/\bfor\s+(select|insert|update|delete|all)\b/i.exec(before)?.[1] ?? 'all').toLowerCase();
    // What a user may change a row of their own into (UPDATE ... WITH CHECK) opens nothing by itself.
    const counts = [clauses.using, clauses.using && command !== 'all' ? null : clauses.check].filter(Boolean);
    const own = roles.filter((x) => !SERVICE.has(x) && !EVERY_ROLE.has(x));
    const bad = counts.includes('open') || counts.includes('editable');
    if (bad && own.length && !roles.some((x) => EVERY_ROLE.has(x))) { unknown(s.at, `policy on storage.objects for the role ${own.join(', ')}`, `it checks no user, and scan does not know who has the role ${own.join(', ')}`); continue; }
    if (counts.includes('open')) { out.push({ at: s.at, evidence: `policy on storage.objects for ${command} checks no user: ${s.shown}` }); continue; }
    if (bad) { out.push({ at: s.at, evidence: `policy on storage.objects for ${command} trusts user_metadata, which users can change themselves: ${s.shown}` }); continue; }
    const doubt = counts.find((c) => c.unknown); if (!doubt) continue;
    if (doubt.calls) unknown(s.at, `policy on storage.objects depends on ${doubt.unknown}`, `whether it checks the user depends on ${doubt.unknown}, whose body scan does not read`);
    else unknown(s.at, 'policy on storage.objects', `whether it checks the user cannot be read: ${doubt.unknown}`);
  }
  const ALTER = new RegExp(`^\\s*(?:if\\s+exists\\s+)?(?:only\\s+)?${TABLE}`, 'i');
  for (const s of statements(views, /\balter\s+table\b/gi, ALTER, 'objects')) {
    if (s.which === 'yes' && /\bdisable\s+row\s+level\s+security\b/i.test(s.mask)) out.push({ at: s.at, evidence: `row level security turned off on storage.objects: ${s.shown}` });
  }
  return out.sort((a, b) => a.at - b.at);
}

// A boolean as SQL writes it: true, false, or null when it is worked out at run time.
function truth(value) {
  let v = unquote(value ?? '').replace(/\s+/g, ' ').trim(); if (v.length > 200) return null;
  v = v.replace(/\s+as\s+\w+$/i, '');
  for (let n = 0; n < 5; n++) v = v.replace(/::\s*\w+$/, '').trim().replace(/^\(([^()]*)\)$/, '$1').trim();
  v = v.replace(/^'+([^']*)'+$/, '$1').toLowerCase();
  return /^(true|t|yes|on|1)$/.test(v) ? true : /^(false|f|no|off|0|null|default|excluded\.public)$/.test(v) ? false : null;
}

/** Buckets made public by insert or update: hits {at, evidence, notChecked?}. */
export function publicBuckets(views) {
  const out = [];
  const unknown = (at, what) => out.push({ at, evidence: what, notChecked: `${what}, so scan cannot tell whether the bucket is public` });
  const assigned = (s, text, mask, what) => { // set a = b, public = true
    const until = /\b(?:where|from|returning)\b/i.exec(mask); const end = until ? until.index : mask.length;
    for (const [t] of split(text.slice(0, end), mask.slice(0, end), ',')) {
      const m = /^\s*(?:\w+\s*\.\s*)?"?public"?\s*=([\s\S]*)$/i.exec(t);
      if (m ? truth(m[1]) === true : false) return void out.push({ at: s.at, evidence: `${what} ... public = true` });
      if (m ? truth(m[1]) === null : /^\s*(?:row\s*)?\([^)]*\bpublic\b/i.test(t)) return void unknown(s.at, `${what} sets public to a value worked out at run time`);
    }
  };
  for (const s of statements(views, /\b(insert\s+into|update|copy|merge\s+into)\s+(?:only\s+)?(?=["\w%])/gi, new RegExp(`^${TABLE}`), 'buckets')) {
    const verb = s.m[1].toLowerCase().replace(/\s+/g, ' ');
    if (s.which === 'dynamic') { unknown(s.at, 'a statement on storage.buckets is put together at run time'); continue; }
    let { text, mask } = s;
    if (verb === 'update') {
      const set = /^\s*(?:(?:as\s+)?(?!set\b)"?\w+"?\s+)?set\b/i.exec(mask);
      if (set) assigned(s, text.slice(set[0].length), mask.slice(set[0].length), 'update storage.buckets set'); else unknown(s.at, 'update storage.buckets is written in a way scan does not read');
      continue;
    }
    if (verb !== 'insert into') { if (verb === 'copy' && /^\s*(?:\([^)]*\)\s*)?to\b/i.test(mask)) continue; unknown(s.at, `${verb} storage.buckets loads rows scan does not read`); continue; }
    const on = mask.search(/\bon\s+conflict\b/i); const conflict = on < 0 ? null : /\bdo\s+update\s+set\b/i.exec(mask.slice(on)); const found = out.length;
    if (conflict) { const from = on + conflict.index + conflict[0].length; assigned(s, text.slice(from), mask.slice(from), 'insert into storage.buckets ... on conflict do update set'); if (out.length > found) continue; }
    const tail = /\bon\s+conflict\b|\breturning\b/i.exec(mask); if (tail) { text = text.slice(0, tail.index); mask = mask.slice(0, tail.index); }
    const cols = /^\s*(?:as\s+"?\w+"?\s*)?\(([^()]*)\)\s*(?:overriding\s+\w+\s+value\s*)?/i.exec(mask);
    if (!cols || /^\s*(select|values)\b/i.test(cols[1])) { if (!/^\s*default\s+values/i.test(mask)) unknown(s.at, 'insert into storage.buckets does not name its columns'); continue; }
    const names = text.slice(0, cols[0].length).replace(/^[^(]*\(/, '').replace(/\)[^)]*$/, '').split(',').map((c) => unquote(c).trim().toLowerCase());
    const nth = names.indexOf('public'); if (nth < 0) continue; // private unless it says so
    text = text.slice(cols[0].length); mask = mask.slice(cols[0].length); const base = s.body + cols[0].length;
    const rows = []; let read = true; // [offset, values]
    const values = /^\s*values\b/i.exec(mask); const select = /^\s*select\b/i.exec(mask);
    if (values) {
      let pos = values[0].length;
      for (let m; (m = /^[\s,]*\(/.exec(mask.slice(pos, pos + 2000)));) { const open = pos + m[0].length - 1; const end = closes(mask, open); if (end < 0) { read = false; break; } rows.push([open, split(text.slice(open + 1, end), mask.slice(open + 1, end), ',')]); pos = end + 1; }
      if (mask.slice(pos).trim()) read = false;
    } else if (select && !/\bunion\b/i.test(mask)) {
      const list = split(text.slice(select[0].length), mask.slice(select[0].length), '\\b(?:from|where)\\b')[0];
      rows.push([select[0].length, split(list[0], list[1], ',')]);
    } else read = false;
    let doubt = !read || !rows.length;
    for (const [offset, row] of rows) {
      const value = row.length === names.length ? truth(row[nth][0]) : null;
      if (value === true) out.push({ at: base + offset, evidence: `insert into storage.buckets ... public = true (${cut(row[Math.max(0, names.indexOf('id'))][0], 40)})` });
      else if (value === null) doubt = true;
    }
    if (doubt) unknown(s.at, 'insert into storage.buckets takes public from a value worked out at run time');
  }
  return out;
}

// Calls in a condition to functions of the project: schema-qualified outside pg_catalog and storage
// (public.is_member), or a name that is not a known PostgreSQL function. A known function (concat,
// date_trunc) does not move a policy to not checked (N206): it still raises FR-B05.
const PG_FUNCTIONS = new Set(['using', 'check', 'and', 'or', 'not', 'in', 'exists', 'select', 'from', 'where', 'join', 'on', 'lateral', 'values', 'is', 'between', 'like', 'ilike', 'when', 'then', 'else', 'any', 'all', 'some', 'array', 'row', 'cast', 'coalesce', 'nullif', 'greatest', 'least',
  'lower', 'upper', 'initcap', 'trim', 'btrim', 'ltrim', 'rtrim', 'length', 'char_length', 'octet_length', 'left', 'right', 'substr', 'substring', 'split_part', 'position', 'strpos',
  'replace', 'translate', 'concat', 'concat_ws', 'format', 'repeat', 'reverse', 'lpad', 'rpad', 'starts_with', 'md5', 'encode', 'decode', 'quote_literal', 'quote_ident',
  'now', 'current_date', 'current_time', 'current_timestamp', 'localtimestamp', 'date_trunc', 'date_part', 'extract', 'age', 'to_char', 'to_date', 'to_timestamp', 'make_date', 'make_interval',
  'abs', 'round', 'floor', 'ceil', 'ceiling', 'mod', 'power', 'sqrt', 'random', 'gen_random_uuid', 'uuid_generate_v4',
  'array_length', 'array_position', 'array_positions', 'array_to_string', 'string_to_array', 'unnest', 'cardinality', 'array_append', 'array_cat']);
const PG_PREFIX = /^(regexp_|json_|jsonb_|to_json|to_jsonb|array_|pg_catalog\.)/;
function projectFunctionCalls(cond) {
  return [...new Set([...cond.matchAll(/(?<![\w."])([a-z_]\w*(?:\.[a-z_]\w*)?)\s*\(/gi)].map((m) => m[1].toLowerCase()).filter((n) => {
    if (n.startsWith('storage.')) return false;
    return !PG_FUNCTIONS.has(n) && !PG_PREFIX.test(n);
  }))];
}
