// The report shape the ported storage checks write into (from @filelayer/audit). It is translated
// into this package's report by src/storage/index.js; nothing outside src/storage reads it.
export function newReport(target) {
  return { target, checked: [], notChecked: [], findings: [] };
}
export function addFinding(report, id, f) {
  report.findings.push({ rule: id, severity: f.severity ?? null, message: f.message, evidence: f.evidence ?? {}, fix: f.fix ?? null });
}
