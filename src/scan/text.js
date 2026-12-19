// Small text helpers shared by the detectors. Comments are blanked (newlines kept, so line numbers
// stay right); strings are kept, since settings live in them.
// A /* in the visible text of JSX: after a file type (image/*), or with a closing tag as the first tag
// between it and its */. In a comment that holds JSX, an opening tag comes first. One that starts a line
// or follows { ; ( , and the like is always a comment.
function jsxText(src, i) {
  if (/\b(?:image|video|audio|text|application|font|model|multipart)$/i.test(src.slice(Math.max(0, i - 12), i))) return true;
  if (/(?:^|[\n{;(,=:[&|?])[ \t]*$/.test(src.slice(Math.max(0, i - 40), i))) return false;
  const part = src.slice(i + 2, i + 502); const close = part.indexOf('*/');
  return /<(\/?)[A-Za-z>]/.exec(close < 0 ? part : part.slice(0, close))?.[1] === '/';
}
export const blankJsComments = (src) => lexJs(src).text;

/**
 * JavaScript read once: `text` has its comments blanked, `code` its strings too, `ends` says where
 * each bracket closes. A ' or " string ends with its line, so an apostrophe in JSX text does not
 * turn the rest of the file inside out; ${...} in a template is code; a regular expression is not.
 */
export function lexJs(src) {
  const text = []; const code = []; const ends = new Map(); const stack = []; let i = 0; let last = '';
  const lastClose = src.lastIndexOf('*/') - 1; // after it, no comment closes: hide nothing
  const put = (from, to, t, c) => { const s = src.slice(from, to); const gone = () => s.replace(/[^\n]/g, ' '); text.push(t ? s : gone()); code.push(c ? s : gone()); };
  const template = () => { // from inside a template to its ` or its next ${
    const from = i;
    while (i < src.length && src[i] !== '`' && !(src[i] === '$' && src[i + 1] === '{')) i += src[i] === '\\' ? 2 : 1;
    i = Math.min(i, src.length); put(from, i, true, false); if (i >= src.length) return;
    if (src[i] === '`') { put(i, i + 1, true, true); i++; last = '`'; return; }
    put(i, i + 2, true, false); stack.push({ at: i + 1, c: '}', template: true }); i += 2; last = '{';
  };
  while (i < src.length) {
    const c = src[i]; const n = src[i + 1];
    if (c === '/' && n === '/' && !/\b(?:https?|wss?|s3|gs|ftp):$/.test(src.slice(Math.max(0, i - 7), i))) { let e = src.indexOf('\n', i); if (e < 0) e = src.length; put(i, e, false, false); i = e; continue; }
    if (c === '/' && n === '*' && i < lastClose && !jsxText(src, i)) { const e = src.indexOf('*/', i + 2) + 2; put(i, e, false, false); i = e; continue; }
    const inWord = c === "'" && /[A-Za-z]/.test(src[i - 1] ?? '') && !/\b(?:return|case|typeof|from|import|in|of|else|default|await|yield)$/.test(src.slice(Math.max(0, i - 8), i)); // Don't, in JSX text
    if ((c === '"' || c === "'") && !inWord) {
      let e = i + 1; while (e < src.length && src[e] !== c && src[e] !== '\n') e += src[e] === '\\' ? 2 : 1;
      e = Math.min(e, src.length); put(i, i + 1, true, true); put(i + 1, e, true, false); i = e;
      if (src[i] === c) { put(i, i + 1, true, true); i++; } last = c; continue;
    }
    if (c === '`') { put(i, i + 1, true, true); i++; template(); continue; }
    if (c === '/' && /[(,=:[!&|?{};+]/.test(last || ';')) { // a regular expression, if it closes on this line
      let e = i + 1; let set = false;
      while (e < src.length && e - i < 1000 && src[e] !== '\n' && (set || src[e] !== '/')) { if (src[e] === '\\') e++; else if (src[e] === '[') set = true; else if (src[e] === ']') set = false; e++; }
      if (src[e] === '/') { put(i, e + 1, true, false); i = e + 1; last = '/'; continue; }
    }
    if (c === '(' || c === '[' || c === '{') stack.push({ at: i, c: c === '(' ? ')' : c === '[' ? ']' : '}' });
    else if (stack.length && c === stack.at(-1).c) { const o = stack.pop(); if (o.template) { put(i, i + 1, true, false); i++; template(); continue; } ends.set(o.at, i); }
    text.push(c); code.push(c); if (!/\s/.test(c)) last = c; i++;
  }
  return { text: text.join(''), code: code.join(''), ends };
}

// From the first # or // that starts a word and has an even number of " after it.
export function blankHashComments(src) {
  return src.split('\n').map((l) => {
    let after = l.split('"').length - 1;
    for (let i = 0; i < l.length; i++) {
      if (l[i] === '"') after--;
      else if (after % 2 === 0 && (l[i] === '#' || (l[i] === '/' && l[i + 1] === '/')) && (i === 0 || /\s/.test(l[i - 1]))) {
        const from = Math.max(0, i - 1); return l.slice(0, from) + ' '.repeat(l.length - from);
      }
    }
    return l;
  }).join('\n');
}

// The line starts of the last text asked about, so many hits in one file do not each count its lines.
let lined = null; let starts = [];
export function lineAt(text, offset) {
  if (lined !== text) { lined = text; starts = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1); }
  let lo = 0; let hi = starts.length;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid; }
  return lo + 1;
}

/** Where each bracket of `text` closes, read once from its start, skipping strings; -1 if it does not. */
export function closings(text) {
  const pairs = { '(': ')', '{': '}', '[': ']' };
  const ends = new Map(); const stack = []; let q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q || (c === '\n' && q !== '`')) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (pairs[c]) stack.push({ i, c: pairs[c] });
    else if (stack.length && c === stack[stack.length - 1].c) ends.set(stack.pop().i, i);
  }
  return ends;
}

/** The text between the parenthesis or brace at `open` and its match, skipping strings. */
export function balanced(text, open) {
  const pairs = { '(': ')', '{': '}', '[': ']' };
  const stack = [pairs[text[open]]];
  let q = null;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q || (c === '\n' && q !== '`')) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return text.slice(open + 1, i); }
  }
  return text.slice(open + 1);
}

/** Numbers written as 3600, 60 * 60 * 24, 7*24*3600, 86_400, or a const of the same file. */
export function evalNumber(expr, consts = {}, depth = 0, at = Infinity) {
  if (depth > 3) return null;
  let e = String(expr).trim().replace(/_/g, '');
  if (e.length > 200) return null; // not a number anyone wrote
  while (/^\(.*\)$/.test(e)) e = e.slice(1, -1).trim();
  if (/^\d+(\.\d+)?$/.test(e)) return Number(e);
  if (/^[A-Za-z$][\w$]*$/.test(e) && consts[e] !== undefined) return evalNumber(valueAt(consts[e], at), consts, depth + 1, at);
  if (/^[\w$\s*+().]+$/.test(e)) {
    const sum = e.split('+').map((part) => part.split('*').map((f) => evalNumber(f, consts, depth + 1, at)));
    if (sum.some((p) => p.some((f) => f === null))) return null;
    return sum.reduce((s, p) => s + p.reduce((a, b) => a * b, 1), 0);
  }
  return null;
}

// A name may be given a value more than once in a file: the last one before `at` counts, or the first.
function valueAt(list, at) { let lo = 0; let hi = list.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (list[mid].at <= at) lo = mid; else hi = mid; } return list[lo].value; }
export function numericConsts(text) {
  const consts = Object.create(null);
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z$][\w$]*)\s*(?::\s*number\s*)?=\s*(?!\s)([\d_\s*+()A-Za-z$]{1,200}?)(?=[;\n])/g)) (consts[m[1]] ??= []).push({ at: m.index, value: m[2].trim() });
  return consts;
}

/** Same length, string contents blanked: positions found here are never inside a string. */
export function blankStrings(src) {
  let out = ''; let q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '\\') { out += '  '; i++; continue; }
      if (c === q || (c === '\n' && q !== '`')) { q = null; out += c; continue; }
      out += c === '\n' ? '\n' : ' '; continue;
    }
    if (c === '"' || c === "'" || c === '`') q = c;
    out += c;
  }
  return out;
}

/**
 * Python: comments blanked, and the contents of triple-quoted strings (docstrings) blanked too, so
 * an example in a docstring is not read as code. Single-line strings are kept, since settings live
 * in them. Same length, newlines kept.
 */
export function blankPyComments(src) {
  let out = ''; let i = 0; let q = null;
  while (i < src.length) {
    const c = src[i];
    if (q) {
      if (q.length === 3) {
        if (src.startsWith(q, i)) { out += q; i += 3; q = null; continue; }
        if (c === '\\') { out += src[i + 1] === '\n' ? ' \n' : '  '; i += 2; continue; }
        out += c === '\n' ? '\n' : ' '; i++; continue;
      }
      out += c;
      if (c === '\\') { out += src[i + 1] ?? ''; i += 2; continue; }
      if (c === q || c === '\n') q = null;
      i++; continue;
    }
    if ((c === '"' || c === "'") && src.startsWith(c.repeat(3), i)) { q = c.repeat(3); out += q; i += 3; continue; }
    if (c === '"' || c === "'") { q = c; out += c; i++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    out += c; i++;
  }
  return out;
}

/** Python names bound to a number in the same file: TTL = 60 * 60 * 24, or TTL: int = 3600. */
export function pyNumericConsts(text) {
  const consts = Object.create(null);
  for (const m of text.matchAll(/^[ \t]*([A-Za-z_]\w*)\s*(?::\s*int\s*)?=\s*(?!\s)([\d_\s*+()A-Za-z]{1,200}?)$/gm)) (consts[m[1]] ??= []).push({ at: m.index, value: m[2].trim() });
  return consts;
}

/**
 * Seconds in a Python duration expression: a number or a product (via evalNumber), or
 * timedelta(days=.., hours=.., minutes=.., seconds=.., weeks=..) optionally wrapped in
 * int(... .total_seconds()). Anything else is unknown (null), and an unknown never raises.
 */
export function pySeconds(expr, consts = {}, at = Infinity) {
  let e = String(expr).trim();
  const wrapped = /^int\(\s*([\s\S]*)\.total_seconds\(\)\s*\)$/.exec(e) ?? /^([\s\S]*)\.total_seconds\(\)$/.exec(e);
  if (wrapped) e = wrapped[1].trim();
  const td = /^(?:datetime\.)?timedelta\(([^()]*)\)$/.exec(e);
  if (td) {
    const unit = { weeks: 604800, days: 86400, hours: 3600, minutes: 60, seconds: 1 };
    let total = 0;
    for (const part of td[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const kv = /^(weeks|days|hours|minutes|seconds)\s*=\s*(.+)$/.exec(part);
      const n = kv ? evalNumber(kv[2], consts, 0, at) : null;
      if (n === null) return null;
      total += n * unit[kv[1]];
    }
    return total;
  }
  return evalNumber(e, consts, 0, at);
}
