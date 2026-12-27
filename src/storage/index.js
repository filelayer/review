// Live checks of the user's own bucket, translated into this package's rules and report.
// Credentials come only from REVIEW_* environment variables, and destinations only from what the
// user writes on the command line; nothing here is reachable from the MCP server (review of T3,
// condition of 06 on porting these checks).
import { checkStorage } from './check.js';
import { newReport, addFinding } from '../report.js';

export const FLA_TO_FR = {
  'FLA-S01': 'FR-B01', 'FLA-S02': 'FR-B02', 'FLA-S03': 'FR-B04', 'FLA-S04': 'FR-B06', 'FLA-S05': 'FR-B04',
  'FLA-S06': 'FR-C01', 'FLA-S07': 'FR-B07', 'FLA-S08': 'FR-B08', 'FLA-R01': 'FR-B04', 'FLA-R02': 'FR-B04', 'FLA-R03': 'FR-C01',
};
// FLA-S06 and FLA-R03 become FR-C03 instead when the finding says so (evidence.fr, src/cors.js).
// FLA-S09 (CORS refuses direct upload from your app) is about the app working, not about access: a note.
const AS_NOTE = new Set(['FLA-S09']);

export function credentialsFromEnv(env) {
  const accessKeyId = env.REVIEW_AWS_ACCESS_KEY_ID, secretAccessKey = env.REVIEW_AWS_SECRET_ACCESS_KEY;
  const credentials = accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey, ...(env.REVIEW_AWS_SESSION_TOKEN ? { sessionToken: env.REVIEW_AWS_SESSION_TOKEN } : {}) } : null;
  const cloudflare = env.REVIEW_CLOUDFLARE_ACCOUNT_ID && env.REVIEW_CLOUDFLARE_API_TOKEN ? { accountId: env.REVIEW_CLOUDFLARE_ACCOUNT_ID, apiToken: env.REVIEW_CLOUDFLARE_API_TOKEN } : undefined;
  return { credentials, cloudflare };
}

export async function storage(opts, env = process.env) {
  const { credentials, cloudflare } = credentialsFromEnv(env);
  if (!credentials) throw new TypeError('set REVIEW_AWS_ACCESS_KEY_ID and REVIEW_AWS_SECRET_ACCESS_KEY (and REVIEW_AWS_SESSION_TOKEN for temporary credentials); no other variable is read');
  const legacy = await checkStorage({ ...opts, credentials, ...(cloudflare ? { cloudflare } : {}) });
  const t = legacy.target;
  const report = newReport({ kind: 'storage', provider: t.provider, bucket: t.bucket, host: t.host, access: t.access });
  for (const f of legacy.findings) {
    const method = f.evidence?.method === 'behaviour' ? 'seen from the service' : 'read from its configuration';
    if (AS_NOTE.has(f.rule)) { report.notes.push(`${f.message} (${method})`); continue; }
    addFinding(report, { rule: f.evidence?.fr ?? FLA_TO_FR[f.rule], status: 'confirmed', observed: true, evidence: `bucket ${t.bucket}, ${method}: ${f.message}`, ...(f.fix ? { fix: f.fix } : {}) });
  }
  // A CORS check covers both FR-C01 and FR-C03: which one a finding is depends on the rule found.
  const checked = [...new Set(legacy.checked.flatMap((c) => (FLA_TO_FR[c.rule] === 'FR-C01' ? ['FR-C01', 'FR-C03'] : [FLA_TO_FR[c.rule] ?? c.rule])))];
  report.checked.push(`bucket ${t.bucket} on ${t.host}, credentials could read: ${t.access}`, ...(checked.length ? [`rules ${checked.join(' ')}`] : []));
  // A rule checked by one probe is not also "not checked" because another probe does not apply (on
  // R2, the S3 CORS check is not part of the service while the R2 one checks FR-C01), and the same
  // reason for the same rule is said once.
  const seen = new Set();
  for (const n of legacy.notChecked) {
    const what = n.rule ? (FLA_TO_FR[n.rule] ?? n.rule) : `bucket ${t.bucket}`;
    if (checked.includes(what) || seen.has(`${what}\n${n.reason}`)) continue;
    seen.add(`${what}\n${n.reason}`);
    report.notChecked.push({ what, reason: n.reason });
  }
  return report;
}
