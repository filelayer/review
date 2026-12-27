// JSON, SARIF 2.1.0 and Markdown renderings of a report. Text lives in report.js.
import { ruleById } from './rules/registry.js';
import { withFilelayerLine, withManagedLine, comingSoonLine } from './report.js';
import { inspectLines } from './url/inspect.js';

export const renderJson = (r) => JSON.stringify(r, null, 2) + '\n';

// A SARIF uri is a URI reference, so a file name is written the way a URI writes it: [id] becomes
// %5Bid%5D, a space %20, and a colon is encoded so that a first folder like c: is not read as a scheme.
// The other characters a path segment allows, such as @ $ + = ( ), stay as they are, and so does /.
export const uriPath = (path) => path.split('/').map((s) => encodeURIComponent(s).replace(/%(24|26|2B|2C|3B|3D|40)/g, (m) => decodeURIComponent(m))).join('/');

// The line after Fix comes from the finding itself, as in the text and Markdown reports.
const helpExtra = (s) => { return s.withFilelayer ? `\nWith Filelayer (optional): ${withFilelayerLine(s.withFilelayer)}` : `${s.comingSoon ? `\nComing soon in Filelayer: ${comingSoonLine(s.comingSoon)}` : ''}${s.withManaged ? `\nWith Filelayer Managed (optional): ${withManagedLine(s.withManaged)}` : ''}`; };

// place, when given: { prefix: the scanned folder from the repository's root, id: the category }.
export function renderSarif(r, place = {}) {
  const from = place.prefix ? `${place.prefix}/` : '';
  const used = [...new Set(r.findings.map((f) => f.rule))];
  const level = { high: 'error', medium: 'warning', low: 'note' };
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      ...(place.id ? { automationDetails: { id: place.id } } : {}),
      tool: { driver: {
        name: r.tool.name, version: r.tool.version, informationUri: 'https://github.com/filelayer/review',
        rules: used.map((id) => { const x = ruleById(id); return { id, name: id, shortDescription: { text: x.title }, fullDescription: { text: x.why }, help: { text: `Fix: ${x.fix}\nNot a problem when: ${x.falsePositives}${helpExtra(r.findings.find((f) => f.rule === id))}` }, helpUri: `https://github.com/filelayer/review/blob/main/rules/${id}.md`, defaultConfiguration: { level: level[x.severity] } }; }),
      } },
      results: r.findings.filter((f) => f.file).map((f) => ({
        ruleId: f.rule, level: level[f.severity],
        message: { text: `${f.status === 'confirmed' ? 'Confirmed' : 'Suspected'}: ${f.title}.${f.evidence ? ` ${f.evidence}.` : ''}${f.note ? ` Note: ${f.note}.` : ''}${f.dependsOn ? ` Depends on: ${f.dependsOn}` : ''} Fix: ${f.fix}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: uriPath(from + f.file) }, region: { startLine: f.line ?? 1 } } }],
        properties: { status: f.status },
      })),
    }],
  }, null, 2) + '\n';
}

export function renderMarkdown(r) {
  const out = [`## File security review`, '', `${r.tool.name} ${r.tool.version}. ${r.tool.maker}`, ''];
  for (const [status, h] of [['confirmed', 'Confirmed'], ['suspected', 'Suspected (read from code; check what each depends on)']]) {
    const list = r.findings.filter((f) => f.status === status);
    out.push(`### ${h}: ${list.length}`, '');
    for (const f of list) {
      out.push(`- **${f.rule}** (${f.severity}) \`${f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : 'running app'}\`: ${f.title}`);
      if (f.evidence) out.push(`  - evidence: ${f.evidence}`);
      if (f.note) out.push(`  - note: ${f.note}`);
      if (f.dependsOn) out.push(`  - depends on: ${f.dependsOn}`);
      out.push(`  - fix: ${f.fix}`);
      if (f.withFilelayer) out.push(`  - with Filelayer (optional): ${withFilelayerLine(f.withFilelayer)}`);
      if (f.comingSoon) out.push(`  - coming soon in Filelayer: ${comingSoonLine(f.comingSoon)}`);
      if (f.withManaged) out.push(`  - with Filelayer Managed (optional): ${withManagedLine(f.withManaged)}`);
    }
    out.push('');
  }
  if (r.proofs?.length) {
    out.push('### Checks run against the app', '', '| Result | Check | Request | Answer |', '|---|---|---|---|');
    for (const p of r.proofs) out.push(`| ${p.result}${p.rule ? ` ${p.rule}` : ''} | ${p.check} | ${p.request ? `\`${p.request}\` as ${p.as}` : ''} | ${p.answer ?? ''} |`);
    out.push('');
  }
  if (r.urls?.length) {
    out.push('### What each URL says', '');
    for (const i of r.urls) { const [head, ...rest] = inspectLines(i); out.push(`- ${head}`, ...rest.map((l) => `  - ${l.trim()}`)); }
    out.push('');
  }
  out.push(`Checked: ${r.checked.join('; ')}`, '');
  if (r.notChecked.length) out.push(`Not checked: ${r.notChecked.map((n) => `${n.what} (${n.reason})`).join('; ')}`, '');
  out.push(`_${r.disclaimer}_`, '');
  return out.join('\n');
}
