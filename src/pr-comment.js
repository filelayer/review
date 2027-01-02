// The one comment the GitHub Action keeps on a pull request (D226), as pure functions: which
// findings it is about, what the comment says, and whether to create, edit or leave it.
//
// The scanned tree is the pull request's own code, so anything taken from it is hostile: a file
// name or a line of evidence could carry markdown, HTML, a link or an @mention that pings
// somebody. Text from the pull request is only ever written inside an inline code span, whose
// backtick fence is longer than any run of backticks in the text, on one line. Everything outside
// code spans comes from this package: the rule's id, severity, title and fix, and a link to the
// rule's page in this repository.
import { ruleById } from './rules/registry.js';

export const MARKER = '<!-- filelayer-review:pr-comment -->';
export const BOT = 'github-actions[bot]';
export const MAX_FINDINGS = 30;
// GitHub refuses a comment body over 65536 characters.
export const MAX_BODY = 65536;
const MAX_TEXT = 300;

// An inline code span that shows text exactly, whatever it contains: newlines become spaces, and
// the fence is one backtick longer than the longest run in the text, padded with a space when
// the text starts or ends with a backtick (CommonMark strips one space on each side).
export function codeSpan(text) {
  let t = String(text ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ');
  if (t.length > MAX_TEXT) t = `${t.slice(0, MAX_TEXT)}...`;
  if (t === '') t = ' ';
  const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = t.startsWith('`') || t.endsWith('`') || /^ .* $/.test(t) ? ' ' : '';
  return `${fence}${pad}${t}${pad}${fence}`;
}

// Findings in files the pull request changes. A finding's file is relative to the scanned
// folder; changed files are relative to the repository root, as git diff --name-only prints them.
export function inChangedFiles(findings, changed, scanned = '.') {
  const prefix = String(scanned).replace(/^\.\/?/, '').replace(/\/+$/, '');
  const set = new Set(changed.map((c) => c.trim()).filter(Boolean));
  return findings.filter((f) => f.file && set.has(prefix ? `${prefix}/${f.file}` : f.file));
}

const order = { high: 0, medium: 1, low: 2 };

// The comment's body. findings are the ones in changed files; head is the commit they were read
// at. With none, the body says so: it is written only to replace an earlier comment.
export function commentBody(findings, { head, scanned = '.' } = {}) {
  const prefix = String(scanned).replace(/^\.\/?/, '').replace(/\/+$/, '');
  const at = /^[0-9a-f]{7,40}$/.test(head ?? '') ? ` at ${head.slice(0, 7)}` : '';
  if (!findings.length) return `${MARKER}\n**File security review**${at}: no findings in the files this pull request changes.\n`;
  const sorted = [...findings].sort((a, b) => order[a.severity] - order[b.severity] || (a.status === b.status ? 0 : a.status === 'confirmed' ? -1 : 1));
  const shown = sorted.slice(0, MAX_FINDINGS);
  const out = [MARKER, `**File security review**${at}: ${findings.length} finding${findings.length === 1 ? '' : 's'} in the files this pull request changes.`, ''];
  for (const f of shown) {
    const rule = ruleById(f.rule);
    if (!rule) continue;
    const where = `${prefix ? `${prefix}/` : ''}${f.file}${Number.isInteger(f.line) ? `:${f.line}` : ''}`;
    const status = f.status === 'confirmed' ? 'confirmed' : 'suspected';
    out.push(`- [${rule.id}](https://github.com/filelayer/review/blob/main/rules/${rule.id}.md) ${rule.severity}, ${status}: ${rule.title}, in ${codeSpan(where)}`);
    if (f.evidence) out.push(`  evidence: ${codeSpan(f.evidence)}`);
    out.push(`  fix: ${rule.fix}`);
  }
  if (sorted.length > shown.length) out.push('', `And ${sorted.length - shown.length} more: the job summary lists every finding.`);
  out.push('', 'A suspected finding is read from the code: the job summary says what each one depends on.');
  let body = out.join('\n') + '\n';
  if (body.length > MAX_BODY) body = `${MARKER}\n**File security review**${at}: ${findings.length} findings in the files this pull request changes; the job summary lists them.\n`;
  return body;
}

// Workflow command annotations, one per finding, at most MAX_FINDINGS. The log reads every line
// that starts with :: as a command, so a file name or evidence with a newline could otherwise end
// the annotation and start ::add-mask::, ::stop-commands:: or another ::error (06 on D226). GitHub's
// escaping: in the message % CR LF become %25 %0D %0A; in a property, also : and , as %3A %2C.
export const escapeData = (s) => String(s ?? '').replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
export const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
export function annotations(findings, scanned = '.') {
  const prefix = String(scanned).replace(/^\.\/?/, '').replace(/\/+$/, '');
  const level = { high: 'error', medium: 'warning', low: 'notice' };
  return findings.slice(0, MAX_FINDINGS).flatMap((f) => {
    const rule = ruleById(f.rule);
    if (!rule) return [];
    const file = `${prefix ? `${prefix}/` : ''}${f.file}`;
    const line = Number.isInteger(f.line) ? `,line=${f.line}` : '';
    const ev = String(f.evidence ?? '').slice(0, MAX_TEXT);
    const msg = `${f.status === 'confirmed' ? 'Confirmed' : 'Suspected'}: ${rule.title}.${ev ? ` Evidence: ${ev}.` : ''} Fix: ${rule.fix}`;
    return [`::${level[rule.severity]} file=${escapeProperty(file)}${line},title=${escapeProperty(`${rule.id} ${rule.title}`)}::${escapeData(msg)}`];
  });
}

// What to do, given the pull request's comments as the API lists them ({ id, body, user: { login,
// type } }). Only a comment by the Actions bot that carries the marker is ours: a person who
// pastes the marker into a comment does not make it editable. With two of ours (two runs that
// looked at the same time), the oldest is kept and the others are deleted.
export function plan(comments, body, hasFindings) {
  const ours = comments.filter((c) => c?.user?.login === BOT && c?.user?.type === 'Bot' && String(c.body ?? '').startsWith(MARKER)).sort((a, b) => a.id - b.id);
  const [keep, ...extra] = ours;
  const remove = extra.map((c) => c.id);
  if (!keep) return hasFindings ? { action: 'create', remove } : { action: 'none', remove };
  if (keep.body === body) return { action: 'none', id: keep.id, remove };
  return { action: 'update', id: keep.id, remove };
}
