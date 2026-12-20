// Which code speaks for a line. A check (an allow-list, a membership test, an attachment header)
// counts for a route only if it is in that route or in something it uses, not because it is
// somewhere in the same file (N227).
const CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'return', 'await', 'function']);
const ROUTE = /\.\s*(?:get|post|put|patch|delete|options|head|all|route|on|handle|handler|mutation|query|action|subscription)\s*(?:<[^<>()]*>)?\s*$/;
// Method names too common to mean the one declared in this file.
const COMMON = new Set(['get', 'set', 'has', 'put', 'post', 'patch', 'delete', 'head', 'options', 'all', 'use', 'json', 'send', 'text', 'map', 'filter', 'find', 'create', 'update', 'remove', 'upload', 'download', 'constructor', 'then', 'on', 'from', 'handler', 'list', 'run', 'parse']);

// Middleware counts for every route of the file only if it is for every path: .use( given the middleware
// itself (a function, a call, or one name alone), or the path '/', '*' or '/*' written in the call.
// A path of its own, such as app.use('/admin', ...), a list, a regular expression or a name followed by
// more arguments, which may be a path, does not count: a route outside it is reported, not missed.
// Fastify's addHook takes the hook's name first and counts as before.
const ALL_PATHS = new Set(['/', '*', '/*']);
export function everyPath(statement) {
  const m = /^\s*[\w$]+\s*\.\s*(use|addHook)\s*\(\s*/.exec(statement); if (!m) return false;
  if (m[1] === 'addHook') return true;
  const rest = statement.slice(m[0].length);
  const quoted = /^(['"`])((?:\\.|(?!\1)[^\\\n])*)\1\s*,/.exec(rest);
  if (quoted) return !/\$\{/.test(quoted[2]) && ALL_PATHS.has(quoted[2]);
  if (/^['"`[\/]/.test(rest)) return false;
  const name = /^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*\s*/.exec(rest);
  if (name && !/^(?:async|function)\b/.test(rest)) return rest[name[0].length] !== ',';
  return true;
}

/** For JavaScript: at => a test of the text that speaks for that position, or null if it is too much to read. `code` is `text` with strings blanked. */
export function jsScopes(text, code, ends) {
  const opens = [...ends.keys()].sort((a, b) => a - b); const opener = new Map([...ends].map(([a, b]) => [b, a]));
  const parent = new Map(); const stack = [];
  for (const o of opens) { while (stack.length && ends.get(stack.at(-1)) < o) stack.pop(); parent.set(o, stack.at(-1) ?? -1); stack.push(o); }
  // Functions with a name, and the callbacks of routes: each speaks for itself.
  const units = [];
  for (const o of opens) {
    if (code[o] !== '{') continue;
    const before = code.slice(Math.max(0, o - 300), o);
    const m = /(\)|[\w$]+)\s*(?::\s*[\w$'"[<][^;{}()=]{0,200}?)?\s*(=>)?\s*$/.exec(before); if (!m || (m[1] !== ')' && !m[2])) continue;
    const close = o - before.length + m.index; let start = m[1] === ')' ? opener.get(close) : close; if (start === undefined) continue;
    const head = code.slice(Math.max(0, start - 200), start); let name;
    if (m[2]) name = /([\w$]+)\s*(?::[^=;]{0,150})?[=:]\s*(?:async\s*)?(?:<[^<>]*>\s*)?$/.exec(head)?.[1];
    else { name = /([\w$]+)\s*(?:<[^<>]*>)?\s*$/.exec(head)?.[1]; if (name && name !== 'function' && CONTROL.has(name)) continue; if (name === 'function') name = /([\w$]+)\s*[=:]\s*(?:async\s+)?function\s*$/.exec(head)?.[1]; }
    const up = parent.get(o); const route = up >= 0 && code[up] === '(' && ROUTE.test(code.slice(Math.max(0, up - 80), up));
    if (name) start = decorated(code, opener, start - head.length + head.lastIndexOf(name)); // from its name on, and its decorators
    if (name || route) units.push({ start, end: ends.get(o), name });
  }
  units.sort((a, b) => a.start - b.start); const unitStarts = units.map((u) => u.start);
  // Statements at the top of the file.
  const starts = [0];
  for (let i = 0; i < code.length; i++) {
    if (ends.has(i)) { i = ends.get(i); continue; }
    if (code[i] === ';' || (code[i] === '\n' && /[\w$@([]/.test(code[i + 1] ?? ''))) starts.push(i + 1);
  }
  for (let i = starts.length - 2; i >= 0; i--) if (/^\s*@/.test(code.slice(starts[i], starts[i] + 50))) starts.splice(i + 1, 1); // a decorator belongs to the class after it
  const index = (list, at) => { let lo = 0; let hi = list.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (list[mid] <= at) lo = mid; else hi = mid; } return lo; };
  const declared = new Map(); const declare = (n, from, to, method) => { if (!declared.has(n)) declared.set(n, []); declared.get(n).push({ from, to, method }); };
  const nameAt = new Map();
  starts.forEach((from, i) => { const m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:const|let|var|function\s*\*?|class)\s+([\w$]+)/.exec(code.slice(from, from + 200)); if (m) { nameAt.set(from, m[1]); declare(m[1], from, starts[i + 1] ?? code.length); } });
  for (const u of units) if (u.name) declare(u.name, u.start, u.end + 1, true);
  const applied = starts.map((from, i) => [from, starts[i + 1] ?? code.length]).filter(([from]) => /^\s*[\w$]+\s*\.\s*(?:use|addHook)\s*\(/.test(code.slice(from, from + 100)) && everyPath(text.slice(from, from + 300)));
  const cache = new Map();
  const scopeAt = (at, spend, { middleware = false } = {}) => {
    const s = index(starts, at); const from = starts[s]; const to = starts[s + 1] ?? text.length;
    let first = index(unitStarts, from); while (first < units.length && units[first].start < from) first++;
    const near = []; for (let i = first; i < units.length && units[i].start < to; i++) near.push(units[i]);
    if (!spend(near.length, at)) return null;
    const around = near.filter((u) => u.start <= at && at <= u.end);
    const key = `${from}:${around.map((u) => u.start)}:${middleware}`; if (cache.has(key)) return cache.get(key);
    let own = ''; let ownCode = ''; let pos = from; // the statement without the other functions and routes in it
    for (const u of near) { if (around.includes(u) || u.start < pos) continue; own += text.slice(pos, u.start); ownCode += code.slice(pos, u.start); pos = u.end + 1; }
    own += text.slice(pos, to); ownCode += code.slice(pos, to); if (!spend(own.length, at)) return null;
    const parts = [own]; const taken = new Set([from]); let last = [ownCode]; // names are looked up where strings are blank
    const mine = new Set([nameAt.get(from), ...around.map((u) => u.name)]); // its own name names no other function
    while (last.length) {
      const next = [];
      for (const part of last) for (const m of part.matchAll(/(\bthis\s*\.\s*|\.\s*)?(?<![\w$])([A-Za-z_$][\w$]*)/g)) for (const d of declared.get(m[2]) ?? []) {
        if (taken.has(d.from) || mine.has(m[2]) || (d.from <= at && at < d.to) || (d.method && m[1]?.startsWith('.') && COMMON.has(m[2]))) continue;
        taken.add(d.from); if (!spend(d.to - d.from, at)) return null; parts.push(text.slice(d.from, d.to)); next.push(code.slice(d.from, d.to));
      }
      last = next;
    }
    if (middleware) for (const [a, b] of applied) { if (!spend(b - a, at)) return null; parts.push(text.slice(a, b)); }
    const all = spoken(parts); all.units = around; cache.set(key, all); return all;
  };
  // Names this file hands to others, and whether a function is one: another file may call it.
  const handed = new Set();
  for (const m of code.matchAll(/\bexport\s*\{([^{}]*)\}|\bmodule\s*\.\s*exports\s*=\s*\{([^{}]*)\}/g)) for (const n of (m[1] ?? m[2]).split(',')) handed.add(/[\w$]+/.exec(m[1] === undefined ? n.split(':').pop() : n)?.[0]);
  for (const m of code.matchAll(/\bexport\s+default\s+([\w$]+)\s*(?=[;\n]|$)|\bexports\s*(?:\.\s*[\w$]+\s*)?=\s*([\w$]+)\s*(?=[;\n]|$)/g)) handed.add(m[1] ?? m[2]);
  const exported = (u, outermost) => {
    if (/^\s*(?:(?:async|static)\s+)*(?:private|protected)\b/.test(code.slice(u.start, u.start + 60))) return false;
    if (u !== outermost) return false; // inside another function
    const from = starts[index(starts, u.start)];
    return handed.has(u.name) || handed.has(nameAt.get(from)) || /^\s*(?:@[\s\S]*?\s)?(?:export|(?:module\s*\.\s*)?exports)\b/.test(code.slice(from, from + 300));
  };
  const EXPORT_ONLY = /(?:\bexport\s+default|\bexports\s*(?:\.\s*[\w$]+\s*)?=)\s*$/;
  // Where each function of the file is named, other than where it is declared or exported.
  let uses = null;
  const usesOf = (name) => {
    if (!uses) {
      const lists = [...code.matchAll(/\b(?:export\s*|module\s*\.\s*exports\s*=\s*)\{[^{}]*\}/g)].map((m) => [m.index, m.index + m[0].length]);
      uses = new Map(); const names = new Set(units.map((u) => u.name).filter(Boolean)); const own = new Set(units.filter((u) => u.name).map((u) => code.indexOf(u.name, u.start)));
      for (const m of code.matchAll(/(\.\s*)?(?<![\w$])([A-Za-z_$][\w$]*)/g)) { const at = m.index + m[0].length - m[2].length; if (names.has(m[2]) && !own.has(at) && !(m[1] && COMMON.has(m[2])) && !/(?:\bfunction\s*\*?|\b(?:const|let|var))\s*$/.test(code.slice(Math.max(0, at - 20), at))) { if (EXPORT_ONLY.test(code.slice(Math.max(0, at - 40), at)) && /^\s*(?:[;\n]|$)/.test(code.slice(at + m[2].length, at + m[2].length + 5))) continue; if (/\bexports\s*\.\s*$/.test(code.slice(Math.max(0, at - 20), at)) && /^\s*=(?!=)/.test(code.slice(at + m[2].length, at + m[2].length + 5))) continue; if (lists.some(([a, b]) => a < at && at < b)) continue; if (!uses.has(m[2])) uses.set(m[2], []); uses.get(m[2]).push(at); } }
    }
    return uses.get(name) ?? [];
  };
  // true: the code at `at` says it, or every place that calls or wraps its function does. A function's
  // name: the same, but that function is exported, so another file may call it without. false: neither.
  const says = (at, spend, options, re, depth = 0) => {
    const own = scopeAt(at, spend, options); if (own === null) return null;
    if (own(re) || depth === 3) return own(re);
    for (const u of own.units) {
      const list = u.name ? usesOf(u.name).filter((x) => x < u.start || x > u.end) : []; if (!list.length) continue;
      let all = true; let open = exported(u, own.units[0]) ? u.name : null;
      for (const x of list) { if (!spend(20, at)) return null; const said = says(x, spend, options, re, depth + 1); if (said === null) return null; if (!said) { all = false; break; } if (said !== true) open ??= said; }
      if (all) return open ?? true;
    }
    return false;
  };
  return (at, spend, options) => { const own = scopeAt(at, spend, options); return own === null ? null : (re) => says(at, spend, options, re); };
}

// Back from a method's name over its modifiers and decorators.
function decorated(code, opener, start) {
  for (;;) {
    let i = start - 1; while (i >= 0 && /\s/.test(code[i])) i--;
    if (code[i] === ')' && opener.has(i)) i = opener.get(i) - 1;
    const w = /(@?)([\w$.]+)$/.exec(code.slice(Math.max(0, i - 60), i + 1)); if (!w) return start;
    if (!w[1] && !(code[i + 1] !== '(' && /^(?:public|private|protected|static|async|override)$/.test(w[2]))) return start;
    start = i + 1 - w[0].length;
  }
}

/** The same for Python, by indentation: the function (or method) that holds the line, what it names, the code outside functions and any middleware. */
export function pyScopes(text) {
  const lines = text.split('\n'); const offsets = []; let n = 0; for (const l of lines) { offsets.push(n); n += l.length + 1; }
  const defs = []; const open = []; const owner = Array(lines.length).fill(-1); let decorators = -1;
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const indent = /^[ \t]*/.exec(l)[0].length;
    if (!/^[ \t]*[)\]}]/.test(l)) while (open.length && defs[open.at(-1)].indent >= indent) defs[open.pop()].to = i;
    const m = /^[ \t]*(?:async[ \t]+)?def[ \t]+(\w+)/.exec(l);
    if (/^[ \t]*@/.test(l)) { if (decorators < 0) decorators = i; } else if (m && !open.length) { const from = decorators < 0 ? i : decorators; defs.push({ name: m[1], indent, from, to: lines.length, middleware: /middleware/i.test(lines.slice(from, i).join(' ')) || m[1] === 'process_response' || m[1] === 'dispatch' }); for (let j = from; j < i; j++) owner[j] = defs.length - 1; open.push(defs.length - 1); decorators = -1; } else decorators = -1;
    owner[i] = open.length ? open[0] : -1;
  });
  const outside = lines.filter((l, i) => owner[i] < 0).join('\n');
  const named = new Map(); for (const d of defs) { if (!named.has(d.name)) named.set(d.name, []); named.get(d.name).push(d); }
  const body = (d) => lines.slice(d.from, d.to).join('\n'); const cache = new Map();
  return (at, spend) => {
    let lo = 0; let hi = lines.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (offsets[mid] <= at) lo = mid; else hi = mid; }
    const key = owner[lo]; if (cache.has(key)) return cache.get(key);
    if (!spend(outside.length, at)) return null;
    const parts = [outside]; const taken = new Set(); let last = key < 0 ? [] : [defs[key]]; last.push(...defs.filter((d) => d.middleware && d !== defs[key]));
    while (last.length) {
      const next = [];
      for (const d of last) { if (taken.has(d)) continue; taken.add(d); const b = body(d); if (!spend(b.length, at)) return null; parts.push(b); for (const m of b.matchAll(/(\.\s*)?\b([A-Za-z_]\w*)\s*\(/g)) if (!(m[1] && COMMON.has(m[2]))) if (m[2] !== defs[key]?.name) for (const e of named.get(m[2]) ?? []) if (!taken.has(e)) next.push(e); }
      last = next;
    }
    const all = spoken(parts); cache.set(key, all); return all;
  };
}

// The text found, as a function that says whether a pattern is in it and remembers the answer.
function spoken(parts) {
  const text = parts.join('\n'); const said = new Map();
  return (re, clean) => { if (!said.has(re)) said.set(re, re.test(clean ? clean(text) : text)); return said.get(re); };
}
