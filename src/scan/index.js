// scan: reads the folder it is given with the static detectors and returns one report. No network,
// nothing loaded or run from the project.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { walk } from './walk.js';
import { ownerEvents } from './ownership.js';
import { lineAt } from './text.js';
import { jsonErrorPlace } from '../json-error.js';
import { sqlViews } from './sql.js';
import { DETECTORS, runOn, setsDownloadParam, signedDownloads } from './detectors.js';
import { newReport, addFinding } from '../report.js';
import { RULES, ruleById } from '../rules/registry.js';

export const IGNORE_FILE = 'filelayer-review.json';

export function loadIgnores(dir, path) {
  const p = path ? resolve(path) : join(dir, IGNORE_FILE);
  if (!existsSync(p)) return [];
  let cfg;
  try { cfg = JSON.parse(readFileSync(p, 'utf8')); } catch (e) { throw new UsageError(e instanceof SyntaxError ? `${p}: not valid JSON (${jsonErrorPlace(e)})` : `${p}: cannot read it (${e.code ?? 'error'})`); }
  const list = Array.isArray(cfg.ignore) ? cfg.ignore : [];
  for (const [i, e] of list.entries()) {
    if (!ruleById(e.rule)) throw new UsageError(`${p}: ignore[${i}].rule "${e.rule}" is not a rule`);
    if (!e.reason || String(e.reason).trim().length < 5) throw new UsageError(`${p}: ignore[${i}] needs a reason`);
  }
  return list;
}

export class UsageError extends Error {}

export function scan(dir, options = {}) {
  const root = resolve(dir);
  if (!existsSync(root)) throw new UsageError(`no such folder: ${dir}`);
  const disabled = new Set(options.disable ?? []);
  const only = options.only ? new Set(options.only) : null;
  const ignores = options.ignores ?? loadIgnores(root, options.config);
  const today = (options.today ?? new Date().toISOString().slice(0, 10));
  // options.onSlow(seconds, files), once, when the read has taken options.slowAfterMs (10 s by default):
  // the CLI says which folder it is still reading. It is checked as the read goes, with no timer.
  const started = Date.now(); const slowAfter = options.slowAfterMs ?? 10_000; let said = !options.onSlow;
  const tick = (count) => { if (!said && Date.now() - started >= slowAfter) { said = true; options.onSlow(Math.round((Date.now() - started) / 1000), count); } };
  const { files, stats } = walk(root, tick, { includeTests: options.includeTests, ...(options.limits ? { limits: options.limits } : {}) });
  const report = newReport({ kind: 'code', dir: options.displayDir ?? dir, files: files.length });
  report.suppressed = [];

  const detectors = DETECTORS.filter((d) => !disabled.has(d.id) && (!only || only.has(d.rule)));
  const tooNested = (what, file, line) => report.notChecked.push({ what: `${what} in ${file.rel} from line ${line}`, reason: 'too many nested or unclosed calls or blocks to read the rest of the file' });
  const ignored = (rule, rel, line) => {
    const ign = ignores.find((e) => e.rule === rule && (!e.path || rel === e.path || rel.startsWith(e.path.replace(/\/?$/, '/'))) && (!e.until || e.until >= today));
    if (ign) report.suppressed.push({ rule, file: rel, line, reason: ign.reason });
    return Boolean(ign);
  };
  const seen = new Set(); // one finding per rule and line
  const ownerless = new Map(); // FR-O01 finding -> its table, checked against ALTER TABLE below
  for (const file of files) {
    tick(files.length);
    for (const d of detectors) {
      if (!d.kinds.includes(file.kind)) continue;
      const { hits, cut } = runOn(d.run, file);
      if (cut) tooNested(d.rule, file, cut);
      for (const h of hits) {
        if (h.notChecked) { report.notChecked.push({ what: `${d.rule} at ${file.rel}:${h.line}`, reason: h.notChecked }); continue; }
        if (ignored(d.rule, file.rel, h.line)) continue;
        const key = `${d.rule} ${h.line} ${file.rel}`; if (seen.has(key)) continue; seen.add(key);
        if (h.asNote) { report.notes.push(`${d.rule} at ${file.rel}:${h.line}, not a finding: ${h.evidence}, in files.put of @filelayer/core. ${h.asNote}`); continue; }
        addFinding(report, { rule: d.rule, file: file.rel, line: h.line, evidence: h.evidence });
        if (h.table) ownerless.set(report.findings[report.findings.length - 1], h.table);
      }
    }
  }
  // FR-O01 across migrations. Every SQL file is read, in path order (migration tools name them so they
  // sort in the order they run), and the owner columns of each table are replayed: a CREATE TABLE sets
  // them, ALTER TABLE adds, drops or renames them. A table without an owner column in one file and
  // with one at the end is not reported; a table of files created with one, whose owner columns are
  // all dropped later, is, at the last DROP (06 on PR 2, O3). Down migrations (*.down.sql, down.sql)
  // undo, so they are not replayed.
  if (detectors.some((d) => d.rule === 'FR-O01')) {
    const sqlFiles = files.filter((f) => f.kind === 'sql' && !/(?:^|[/._-])down\.sql$/i.test(f.rel)).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    const tables = new Map();
    for (const f of sqlFiles) {
      const t = sqlViews(f.text).text;
      for (const e of ownerEvents(t)) {
        if (e.kind === 'create') { tables.set(e.table, { owners: new Set(e.owners), dropped: null, created: true }); continue; }
        const entry = tables.get(e.table) ?? tables.set(e.table, { owners: new Set(), dropped: null }).get(e.table);
        if (e.kind === 'add') entry.owners.add(e.column);
        else if (entry.owners.delete(e.column)) entry.dropped = entry.owners.size ? null : { file: f.rel, line: lineAt(t, e.at), column: e.column };
      }
    }
    report.findings = report.findings.filter((f) => !(ownerless.has(f) && tables.get(ownerless.get(f))?.owners.size));
    if (detectors.some((d) => d.id === 'FR-O01/sql')) {
      const reported = new Set([...ownerless].filter(([f]) => report.findings.includes(f)).map(([, table]) => table));
      for (const [table, { owners, dropped, created }] of tables) {
        if (!created || owners.size || !dropped || reported.has(table) || ignored('FR-O01', dropped.file, dropped.line)) continue;
        addFinding(report, { rule: 'FR-O01', file: dropped.file, line: dropped.line, evidence: `table ${table} had an owner or workspace column, and ${dropped.column}, the last of them, is dropped here; nothing adds one back` });
      }
    }
  }
  // FR-B03, django-storages: AWS_DEFAULT_ACL is only the default. When the default storage
  // (STORAGES["default"] or DEFAULT_FILE_STORAGE) is a class of this project that sets its own
  // default_acl to None or a private ACL, that class wins and the setting writes nothing public
  // (cold pass on six SaaS repositories, 30 Dec 2026).
  const privateDefault = djangoPrivateDefault(files);
  if (privateDefault) report.findings = report.findings.filter((f) => !(f.rule === 'FR-B03' && /^AWS_DEFAULT_ACL\b/.test(f.evidence)));
  const u04 = report.findings.filter((f) => f.rule === 'FR-U04');
  if (u04.length) { const note = downloadNote(files, tooNested); if (note) for (const f of u04) f.note = note; }
  report.findings.sort((a, b) => sev(a) - sev(b) || (a.status === b.status ? 0 : a.status === 'confirmed' ? -1 : 1) || a.file.localeCompare(b.file) || a.line - b.line);

  const staticRules = RULES.filter((r) => r.detector.includes('static') && (!only || only.has(r.id))).map((r) => r.id);
  const kinds = [...new Set(files.map((f) => f.kind))];
  report.checked.push(`${files.length} files (${kinds.join(', ') || 'none'})`, `static rules ${staticRules.join(' ')}`);
  for (const [lang, n] of Object.entries(stats.notAnalysed)) report.notChecked.push({ what: `${n} ${lang} files`, reason: 'this language is not analysed yet' });
  if (stats.stopped) report.notChecked.push({ what: `${stats.stopped.at} and every file after it in the folder's order`, reason: `stopped reading after ${stats.stopped.files} files and ${Math.round(stats.stopped.bytes / 1024 / 1024)} MB read, the most one scan looks at (${stats.stopped.limit}); scan a smaller folder` });
  if (stats.tooLarge) report.notChecked.push({ what: `${stats.tooLarge} files over 1 MB`, reason: 'skipped' });
  if (stats.notWrittenHere.count) {
    const n = stats.notWrittenHere.count; const shown = stats.notWrittenHere.shown;
    report.notChecked.push({ what: `${n} generated or minified code files: ${shown.join(', ')}${n > shown.length ? ` and ${n - shown.length} more` : ''}`, reason: 'not written in this project (in generated/prisma, .prisma or __generated__, a tool\'s generated header, or minified lines); skipped' });
  }
  if (stats.tests.count) {
    const n = stats.tests.count; const dirs = [...stats.tests.dirs]; const shown = dirs.slice(0, 10);
    report.notChecked.push({ what: `${n} test, fixture or seed code files, in ${shown.join(', ')}${stats.tests.moreDirs ? (dirs.length > shown.length ? ` and more than ${dirs.length - shown.length} more folders` : ' and other folders') : dirs.length > shown.length ? ` and ${dirs.length - shown.length} more folders` : ''}`, reason: 'not code the app runs for its users; skipped (--include-tests reads them)' });
  }
  if (stats.secretSkipped) report.notChecked.push({ what: `${stats.secretSkipped} secret or credential files`, reason: 'never opened' });
  report.notChecked.push({ what: 'who can read or write whose files in route code (FR-A01, FR-A02, FR-A03), link expiry and revocation (FR-L01, FR-L02)', reason: 'needs reading the code as a reviewer: run the file-review skill in your coding agent' });
  report.notChecked.push({ what: 'the running app', reason: 'run prove with two real sessions' });
  return report;
}

// FR-U04 matters more when the stored type also decides what the browser opens. The note says how the
// project signs its downloads. It changes neither severity nor status: the allow-list is still missing,
// and scan cannot tell whether the upload and the download are of the same bucket.
function downloadNote(files, tooNested) {
  const elsewhere = files.some(setsDownloadParam);
  const all = files.flatMap((file) => { const { hits, cut } = runOn(signedDownloads, file); if (cut) tooNested('how downloads are signed (the note on FR-U04)', file, cut); return hits; }).map((d) => (elsewhere && d.service === 'supabase' && d.how === 'inline' ? { ...d, how: 'changed' } : d));
  const at = (how) => { const l = all.filter((d) => d.how === how).map((d) => `${d.file}:${d.line}`); return l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '); };
  const [attachment, inline, variable, changed, unknown, maybe] = ['attachment', 'inline', 'variable', 'changed', 'unknown', 'maybe'].map(at);
  const parts = [];
  if (inline) parts.push(`signed without asking for an attachment, so the browser may open them, at ${inline}`);
  if (attachment) parts.push(`signed as an attachment, which the browser saves instead of opening, at ${attachment}`);
  if (variable) parts.push(`signed with a download option set at run time, which asks for an attachment unless its value is empty or false, at ${variable}`);
  if (changed) parts.push(`signed with a URL the code may change afterwards, so scan cannot read how the browser receives them, at ${changed}`);
  if (unknown) parts.push(`signed with options scan cannot read at ${unknown}`);
  if (maybe) parts.push(`perhaps signed, though scan cannot tell whether the command is signed or only read by the server, at ${maybe}`);
  return parts.length ? `downloads in this project are ${parts.join('; ')}` : null;
}

const SEV = { high: 0, medium: 1, low: 2 };
const sev = (f) => SEV[f.severity];

function djangoPrivateDefault(files) {
  const py = files.filter((f) => f.kind === 'python');
  const named = py.flatMap((f) => [...f.text.matchAll(/STORAGES\s*(?:\[\s*['"]default['"]\s*\]\s*=\s*\{|=\s*\{[^]*?['"]default['"]\s*:\s*\{)[^}]*?['"]BACKEND['"]\s*:\s*['"]([\w.]+)['"]|DEFAULT_FILE_STORAGE\s*=\s*['"]([\w.]+)['"]/g)].map((m) => (m[1] ?? m[2]).split('.').pop()));
  if (!named.length) return false;
  return named.every((cls) => py.some((f) => {
    const m = new RegExp(`^class\\s+${cls}\\s*\\(([^)]*)\\)\\s*:\\s*\\n((?:[ \\t]+[^\\n]*\\n|[ \\t]*\\n)*)`, 'm').exec(f.text);
    return m && /S3Boto3Storage|S3Storage/.test(m[1]) && /^[ \t]+default_acl\s*=\s*(?:None|['"](?:private|bucket-owner-full-control)['"])/m.test(m[2]);
  }));
}
