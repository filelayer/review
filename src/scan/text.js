// Small text helpers shared by the detectors. Comments are blanked (newlines kept, so line numbers
// stay right); strings are kept, since settings live in them.
export function blankJsComments(src) {
  let out = '';
  let i = 0;
  let q = null; // inside a string: ' " or `
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === q) q = null;
      i++; continue;
    }
    if (c === '"' || c === "'" || c === '`') { q = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') {
      out += '  '; i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2; continue;
    }
    out += c; i++;
  }
  return out;
}

export function blankHashComments(src) {
  return src.split('\n').map((l) => { const m = /(^|\s)(#|\/\/)(?=(?:[^"]*"[^"]*")*[^"]*$)/.exec(l); return m ? l.slice(0, m.index) + ' '.repeat(l.length - m.index) : l; }).join('\n');
}

export function blankSqlComments(src) {
  return src.replace(/--[^\n]*/g, (m) => ' '.repeat(m.length)).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

export const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

/** The text between the parenthesis or brace at `open` and its match, skipping strings. */
export function balanced(text, open) {
  const pairs = { '(': ')', '{': '}', '[': ']' };
  const stack = [pairs[text[open]]];
  let q = null;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return text.slice(open + 1, i); }
  }
  return text.slice(open + 1);
}

/** Numbers written as 3600, 60 * 60 * 24, 7*24*3600, 86_400, or a const of the same file. */
export function evalNumber(expr, consts = {}, depth = 0) {
  if (depth > 3) return null;
  let e = String(expr).trim().replace(/_/g, '');
  while (/^\(.*\)$/.test(e)) e = e.slice(1, -1).trim();
  if (/^\d+(\.\d+)?$/.test(e)) return Number(e);
  if (/^[A-Za-z$][\w$]*$/.test(e) && consts[e] !== undefined) return evalNumber(consts[e], consts, depth + 1);
  if (/^[\w$\s*+().]+$/.test(e)) {
    const sum = e.split('+').map((part) => part.split('*').map((f) => evalNumber(f, consts, depth + 1)));
    if (sum.some((p) => p.some((f) => f === null))) return null;
    return sum.reduce((s, p) => s + p.reduce((a, b) => a * b, 1), 0);
  }
  return null;
}

export function numericConsts(text) {
  const consts = {};
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z$][\w$]*)\s*(?::\s*number\s*)?=\s*([\d_\s*+()A-Za-z$]+?)\s*[;\n]/g)) consts[m[1]] = m[2];
  return consts;
}

/** Same length, string contents blanked: positions found here are never inside a string. */
export function blankStrings(src) {
  let out = ''; let q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '\\') { out += '  '; i++; continue; }
      if (c === q) { q = null; out += c; continue; }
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
  const consts = {};
  for (const m of text.matchAll(/^[ \t]*([A-Za-z_]\w*)\s*(?::\s*int\s*)?=\s*([\d_\s*+()A-Za-z]+?)\s*$/gm)) consts[m[1]] = m[2];
  return consts;
}

/**
 * Seconds in a Python duration expression: a number or a product (via evalNumber), or
 * timedelta(days=.., hours=.., minutes=.., seconds=.., weeks=..) optionally wrapped in
 * int(... .total_seconds()). Anything else is unknown (null), and an unknown never raises.
 */
export function pySeconds(expr, consts = {}) {
  let e = String(expr).trim();
  const wrapped = /^int\(\s*([\s\S]*)\.total_seconds\(\)\s*\)$/.exec(e) ?? /^([\s\S]*)\.total_seconds\(\)$/.exec(e);
  if (wrapped) e = wrapped[1].trim();
  const td = /^(?:datetime\.)?timedelta\(([^()]*)\)$/.exec(e);
  if (td) {
    const unit = { weeks: 604800, days: 86400, hours: 3600, minutes: 60, seconds: 1 };
    let total = 0;
    for (const part of td[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      const kv = /^(weeks|days|hours|minutes|seconds)\s*=\s*(.+)$/.exec(part);
      const n = kv ? evalNumber(kv[2], consts) : null;
      if (n === null) return null;
      total += n * unit[kv[1]];
    }
    return total;
  }
  return evalNumber(e, consts);
}
