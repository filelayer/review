// The report every form returns: the CLI prints it, the MCP server returns it, the skill writes
// findings in the same shape. Confirmed and suspected are never mixed: a finding is confirmed only
// when a literal setting or an observed answer from the app shows it.
import { readFileSync } from 'node:fs';
import { RULES, ruleById } from './rules/registry.js';
import { withFilelayer } from './rules/with-filelayer.js';
import { comingSoon } from './rules/coming-soon.js';
import { withManaged } from './rules/with-managed.js';

/**
 * D194/D195/Managed: what follows the fix for a rule. withFilelayer alone when the rule has it;
 * otherwise comingSoon and withManaged, in that order, each when it has one, both when both are true (00, 27
 * December 2026: coming soon is for whoever uses the library, Managed for whoever would use
 * Managed).
 */
export function suggestionFor(id, { withF = withFilelayer, managed = withManaged, soon = comingSoon } = {}) {
  const w = withF(id);
  if (w) return { withFilelayer: w };
  const m = managed(id);
  const c = soon(id);
  return { ...(c ? { comingSoon: c } : {}), ...(m ? { withManaged: m } : {}) };
}
import { inspectLines } from './url/inspect.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const MAKER = 'Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.';
export const DISCLAIMER = 'These checks do not prove that your files are safe. A clean result means only that nothing listed above was found.';

export function newReport(target) {
  return {
    schemaVersion: 1,
    tool: { name: pkg.name, version: pkg.version, maker: MAKER },
    target,
    checked: [],
    notChecked: [],
    findings: [],
    notes: [],
    disclaimer: DISCLAIMER,
  };
}

/** Add a finding; the rule decides what may be claimed. */
export function addFinding(report, f) {
  const rule = ruleById(f.rule);
  if (!rule) throw new TypeError(`unknown rule ${f.rule}`);
  const status = f.status ?? rule.claims;
  if (status === 'confirmed' && rule.claims !== 'confirmed' && !f.observed) {
    throw new TypeError(`${f.rule} can only be confirmed by an observed answer`);
  }
  report.findings.push({
    rule: rule.id,
    status,
    severity: rule.severity,
    title: rule.title,
    file: f.file ?? null,
    line: f.line ?? null,
    evidence: f.evidence ?? null,
    dependsOn: status === 'suspected' ? (f.dependsOn ?? rule.falsePositives) : null,
    fix: f.fix ?? rule.fix,
    // D194/D195: only for rules Filelayer solves or plans work on, and always after the fix above.
    ...suggestionFor(rule.id),
  });
}

export function renderText(report) {
  const out = [];
  out.push(`${report.tool.name} ${report.tool.version}`);
  out.push(report.tool.maker);
  out.push('');
  const groups = [['confirmed', 'Confirmed'], ['suspected', 'Suspected (read from code; check what each depends on)']];
  for (const [status, heading] of groups) {
    const list = report.findings.filter((f) => f.status === status);
    out.push(`${heading}: ${list.length}`);
    for (const f of list) {
      const where = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '(running app)';
      out.push(`  [${f.rule}] ${f.severity} ${where}`);
      out.push(`    ${f.title}`);
      if (f.evidence) out.push(`    evidence: ${f.evidence}`);
      if (f.note) out.push(`    note: ${f.note}`);
      if (f.dependsOn) out.push(`    depends on: ${f.dependsOn}`);
      out.push(`    fix: ${f.fix}`);
      if (f.withFilelayer) out.push(`    with Filelayer (optional): ${withFilelayerLine(f.withFilelayer)}`);
      if (f.comingSoon) out.push(`    coming soon in Filelayer: ${comingSoonLine(f.comingSoon)}`);
      if (f.withManaged) out.push(`    with Filelayer Managed (optional): ${withManagedLine(f.withManaged)}`);
    }
    out.push('');
  }
  if (report.proofs?.length) {
    out.push('Checks run against the app');
    for (const p of report.proofs) out.push(`  ${p.result === 'finding' ? 'FOUND  ' : p.result === 'ok' ? 'ok     ' : 'not run'} ${p.check}${p.request ? `: ${p.request} as ${p.as} -> ${p.answer}` : ''}${p.rule ? ` [${p.rule}]` : ''}`);
    out.push('');
  }
  if (report.urls?.length) {
    out.push('What each URL says');
    for (const i of report.urls) for (const l of inspectLines(i)) out.push(`  ${l}`);
    out.push('');
  }
  if (report.notes.length) {
    out.push('Notes');
    for (const n of report.notes) out.push(`  ${n}`);
    out.push('');
  }
  if (report.suppressed?.length) {
    out.push(`Silenced by your config: ${report.suppressed.length}`);
    for (const x of report.suppressed) out.push(`  [${x.rule}] ${x.file}:${x.line} (${x.reason})`);
    out.push('');
  }
  out.push(`Checked: ${report.checked.length ? report.checked.join(', ') : 'nothing'}`);
  if (report.notChecked.length) out.push(`Not checked: ${report.notChecked.map((n) => `${n.what} (${n.reason})`).join('; ')}`);
  out.push(report.disclaimer);
  return out.join('\n') + '\n';
}

/** The one-line form of a withFilelayer suggestion, for text, Markdown and SARIF. */
export const withFilelayerLine = (w) => `${w.text} Install: ${w.install}. Docs: ${w.docs} (also ${w.local}).`;

/** The one-line form of a withManaged suggestion. */
export const withManagedLine = (m) => `${m.text} Source: ${m.page}`;

/** The one-line form of a comingSoon note. */
export const comingSoonLine = (c) => `${c.text} Roadmap: ${c.roadmap}`;

export function renderRules() {
  return RULES.map((r) => `${r.id}  ${r.severity.padEnd(6)} ${r.claims.padEnd(9)} ${r.detector.join('+').padEnd(18)} ${r.title}`).join('\n') + '\n';
}
