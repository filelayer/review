// N221: a file written to make scan slow must not be able to. Each case is one hostile file of about
// 300 KB; reading it once takes well under a second, and a search that grows with the square of the
// file took from several seconds to minutes. It runs in a worker, so a regression fails and does not hang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scan } from '../src/scan/index.js';

const SIZE = 300_000; const LIMIT_MS = 5000;
const up = "supabase.storage.from('docs').upload(key, file, { contentType: file.type });\n"; // raises FR-U04, so the note is worked out
const tf = 's3:GetObject '; const py = 'from django import http\nfrom fastapi import x\nstorage = serve\n'; const rules = 'service firebase.storage ';
const CASES = [ // file name, start, repeated part
  ['a.ts', up, 'createSignedUrl(\n'], ['a.ts', up, 'getSignedUrl(a, { expiresIn: (\n'], ['a.ts', up, 'getSignedUrl(new PutObjectCommand(\n'], ['a.ts', up, 'cors(\n'],
  ['a.ts', up, '${\n'], ['a.ts', up, 'const {\n'], ['a.ts', up, '${signedUrl\n'],
  ['a.ts', up + '\n'.repeat(2000), 'token='], ['a.ts', up + '\n'.repeat(2000), 'const a = 1 '], ['a.ts', `${'\n'.repeat(2000)}cors({ credentials: true, origin: `, ' '],
  ['a.py', py, 'document_root=settings.MEDIA_ROOT\n'], ['a.py', py, 'generate_presigned_url(\n'], ['a.py', py, 'FileResponse(\n'],
  ['a.sql', '', 'create policy a on storage.objects '], ['a.sql', '', 'insert into storage.buckets ('],
  ['a.tf', tf, 'cors_rule {'], ['a.tf', tf, 'principals { '], ['a.tf', tf, (i) => (i === 59_999 ? '"' : ' #"" ')], ['a.tf', tf, 'resource "aws_s3_bucket_public_access_block" "a" {'],
  ['a.yml', tf, ' \n'], ['a.yml', tf, 'AllowedOrigins: [\n'], ['a.yml', tf, 's3:* Principal: "*" Allow\n'],
  ['a.rules', rules, 'allow read '], ['a.rules', rules, 'allow read: if '], ['a.rules', `${rules}allow `, ' '],
];
const withFiles = (files, fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'review-time-'));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t);
  let r; try { r = fn(dir); } catch (e) { clean(); throw e; }
  return r instanceof Promise ? r.finally(clean) : (clean(), r);
};
const timed = (dir) => new Promise((done) => {
  const code = `import(${JSON.stringify(new URL('../src/scan/index.js', import.meta.url).href)}).then(({ scan }) => { const { parentPort, workerData } = require('node:worker_threads'); const s = performance.now(); scan(workerData, { ignores: [] }); parentPort.postMessage(performance.now() - s); })`;
  const w = new Worker(code, { eval: true, workerData: dir });
  const t = setTimeout(() => { w.terminate(); done(Infinity); }, LIMIT_MS + 1000);
  w.once('message', (ms) => { clearTimeout(t); done(ms); }); w.once('error', (e) => { clearTimeout(t); done(`threw ${e.message}`); });
});

test(`no file makes scan slow: ${CASES.length} hostile files of 300 KB, each read in under ${LIMIT_MS / 1000} s`, async () => {
  const slow = []; const queue = [...CASES];
  const lane = async () => {
    while (queue.length) {
      const [name, start, part] = queue.shift();
      const ms = await withFiles({ [name]: start + (typeof part === 'function' ? Array.from({ length: SIZE / part(0).length }, (_, i) => part(i)).join('') : part.repeat(Math.ceil(SIZE / part.length))) }, timed);
      if (!(ms < LIMIT_MS)) slow.push(`${name} ${JSON.stringify(String(part).slice(0, 60))}: ${ms}`);
    }
  };
  await Promise.all([lane(), lane()]);
  assert.deepEqual(slow, []);
});

test('a file with too many nested or unclosed calls is named as not checked, and what was read before still counts', () => {
  const bad = 'export const a = (p) => b.createSignedUrl(p, 86400);\n';
  const hostile = bad + 'createSignedUrl(\n'.repeat(20_000);
  const cut = (r) => r.notChecked.filter((n) => /nested or unclosed/.test(n.reason)).map((n) => n.what);
  const r = withFiles({ 'h.ts': hostile, 'up.ts': up, 'z.ts': bad }, (dir) => scan(dir, { ignores: [] }));
  assert.deepEqual(r.findings.filter((f) => f.rule === 'FR-U01').map((f) => `${f.file}:${f.line}`), ['h.ts:1', 'z.ts:1']);
  assert.equal(cut(r).length, 2);
  assert.match(cut(r)[0], /^FR-U01 in h\.ts from line \d+$/);
  assert.match(cut(r)[1], /^how downloads are signed \(the note on FR-U04\) in h\.ts from line \d+$/);
  // A large file with ordinary calls is read whole.
  const large = withFiles({ 'l.ts': `${'export const a = (p) => b.createSignedUrl(p, 60, { download: true });\n'.repeat(12_000)}${bad}` }, (dir) => scan(dir, { ignores: [] }));
  assert.deepEqual([cut(large), large.findings.map((f) => `${f.rule} ${f.line}`)], [[], ['FR-U01 12001']]);
});

test('N222: an ordinary Supabase migration, a policy that checks the user and then an open one on storage.objects, raises FR-B05', () => {
  const table = 'create table public.docs (id uuid primary key, owner uuid not null);\nalter table public.docs enable row level security;\n';
  const own = 'create policy "owners read their docs" on public.docs for select using (auth.uid() = owner);\n';
  const open = 'create policy "signed in users read files" on storage.objects for select to authenticated using (bucket_id = \'docs\');\n';
  const b05 = (sql) => withFiles({ 'm.sql': sql }, (dir) => scan(dir, { ignores: [] })).findings.map((f) => `${f.rule}:${f.line}`);
  assert.deepEqual(b05(table + own + open), ['FR-B05:4']);
  assert.deepEqual(b05(table + open), ['FR-B05:3']);
  assert.deepEqual(b05(table + open + own), ['FR-B05:3']);
});

test('Supabase SQL with quoted names, as supabase db diff and db dump write it, is read like the rest', () => {
  const rules = (sql) => { const r = withFiles({ 'm.sql': sql }, (dir) => scan(dir, { ignores: [] })); return [...r.findings.map((f) => f.rule), ...r.notChecked.filter((n) => /^FR-B05/.test(n.what)).map(() => 'not checked')]; };
  const policy = (rest, name = '"a"') => `CREATE POLICY ${name} ON "storage"."objects" ${rest};\n`;
  for (const open of [policy(`FOR SELECT TO "authenticated" USING (("bucket_id" = 'docs'::"text"))`), policy("as permissive\nfor select\nto authenticated\nusing ((bucket_id = 'docs'::text))"), policy('USING (true)', '"say ""hi"""'), policy('USING (true)', '"only the owner = auth.uid() reads"')]) assert.deepEqual(rules(open), ['FR-B05'], open);
  for (const tied of ['USING (( SELECT "auth"."uid"() AS "uid") = "owner")', 'USING ((("storage"."foldername"("name"))[1] = ("auth"."uid"())::"text"))', 'TO "service_role" USING (true)']) assert.deepEqual(rules(policy(tied)), [], tied);
  assert.deepEqual(rules(policy('USING ("public"."is_member"("name"))')), ['not checked']);
  assert.deepEqual(rules('CREATE POLICY "a" ON "storage"."objects_old" USING (true);'), []);
  assert.deepEqual(rules(`INSERT INTO "storage"."buckets" ("id", "name", "public") VALUES ('docs', 'docs', true);`), ['FR-B04']);
  assert.deepEqual(rules(`INSERT INTO "storage"."buckets" ("id", "name", "public") VALUES ('docs', 'docs', false);`), []);
  assert.deepEqual(rules(`update "storage"."buckets" set "public" = true where id = 'docs';`), ['FR-B04']);
});

test('JSON nested deeper than the call stack is read, not crashed on', () => {
  const cors = '{"AllowedOrigins":["*"],"AllowedMethods":["PUT","DELETE"]}'; const n = 100_000;
  const r = withFiles({ 'c.json': `${'['.repeat(n)}${cors}${']'.repeat(n)}` }, (dir) => scan(dir, { ignores: [] }));
  assert.deepEqual(r.findings.map((f) => f.rule), ['FR-C01']);
});

test('a policy on another table does not hide an open one on storage.objects, and YAML lines are right after a blank line', () => {
  const r = withFiles({
    'p.sql': 'create policy "own" on public.docs using (auth.uid() = owner);\ncreate policy "all; read" on storage.objects for select using (true);\ncreate policy last on storage.objects for insert with check (true)',
    'c.yml': 'Rules:\n\n  - AllowedOrigins: ["*"]\n    AllowedMethods: [PUT, DELETE]\n',
  }, (dir) => scan(dir, { ignores: [] }));
  assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.file}:${f.line}`).sort(), ['FR-B05 p.sql:2', 'FR-B05 p.sql:3', 'FR-C01 c.yml:3']);
});
