import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { listFixtures, scanOne, FIXTURES } from './fixtures.js';
import { DETECTORS } from '../src/scan/detectors.js';
import { UsageError } from '../src/scan/index.js';
import { RULES } from '../src/rules/registry.js';
import { scan } from '../src/scan/index.js';
import { main } from '../src/cli.js';

const fx = listFixtures();

test('every static rule has a detector, a bad fixture per detector and a good fixture; nothing else claims static', () => {
  for (const r of RULES.filter((x) => x.detector.includes('static'))) {
    const ds = DETECTORS.filter((d) => d.rule === r.id);
    assert.ok(ds.length, `${r.id} says static but has no detector`);
    for (const d of ds) assert.ok(fx.some((f) => f.rule === r.id && f.kind === 'bad' && f.key === d.id.split('/')[1]), `no bad fixture for ${d.id}`);
    assert.ok(fx.some((f) => f.rule === r.id && f.kind === 'good'), `no good fixture for ${r.id}`);
  }
  for (const d of DETECTORS) assert.ok(RULES.find((r) => r.id === d.rule)?.detector.includes('static'), `${d.id}: its rule does not list static`);
});

for (const f of fx) {
  test(`${f.rule}/${f.name} ${f.kind === 'bad' ? 'raises' : 'does not raise'} ${f.rule}`, () => {
    const r = scanOne(f.path, f.name);
    const raised = r.findings.filter((x) => x.rule === f.rule);
    if (f.kind === 'bad') {
      assert.ok(raised.length >= 1, `expected ${f.rule}`);
      for (const x of raised) { assert.ok(x.file && x.line >= 1); assert.ok(x.evidence); assert.ok(x.fix); }
    } else assert.deepEqual(raised.map((x) => `${x.line} ${x.evidence}`), []);
  });
}

test('a scan opens no connection of any kind', () => {
  const calls = [];
  const saved = { fetch: globalThis.fetch, connect: net.Socket.prototype.connect, hr: http.request, sr: https.request };
  globalThis.fetch = (...a) => { calls.push(['fetch', String(a[0])]); throw new Error('network'); };
  net.Socket.prototype.connect = function (...a) { calls.push(['socket', JSON.stringify(a[0])]); throw new Error('network'); };
  http.request = (...a) => { calls.push(['http']); throw new Error('network'); };
  https.request = (...a) => { calls.push(['https']); throw new Error('network'); };
  try { scan(FIXTURES, { ignores: [] }); } finally {
    globalThis.fetch = saved.fetch; net.Socket.prototype.connect = saved.connect; http.request = saved.hr; https.request = saved.sr;
  }
  assert.deepEqual(calls, []);
});

test('secret files are never opened, other languages are reported as not analysed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-w-'));
  try {
    writeFileSync(join(dir, '.env.local'), "ACL: 'public-read'\n");
    mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'node_modules', 'x.js'), "x({ACL: 'public-read'})");
    writeFileSync(join(dir, 'app.rb'), 'puts 1');
    const r = scan(dir, { ignores: [] });
    assert.equal(r.findings.length, 0);
    assert.ok(r.notChecked.some((n) => /1 Ruby files/.test(n.what)));
    assert.ok(r.notChecked.some((n) => /secret or credential/.test(n.what)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('silencing needs a reason, is listed, and lapses after its date', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-s-'));
  try {
    writeFileSync(join(dir, 'up.ts'), "s3.send(new PutObjectCommand({ ACL: 'public-read' }))\n");
    writeFileSync(join(dir, 'filelayer-review.json'), JSON.stringify({ ignore: [{ rule: 'FR-B03' }] }));
    assert.throws(() => scan(dir), /needs a reason/);
    writeFileSync(join(dir, 'filelayer-review.json'), JSON.stringify({ ignore: [{ rule: 'FR-B03', reason: 'marketing assets only', until: '2027-01-31' }] }));
    let r = scan(dir, { today: '2027-01-01' });
    assert.equal(r.findings.length, 0); assert.equal(r.suppressed.length, 1);
    r = scan(dir, { today: '2027-02-01' });
    assert.equal(r.findings.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: exit 1 on a finding at or above --fail-on, 0 below it, 2 on a usage error; SARIF is valid JSON', async () => {
  const dir = join(FIXTURES, 'FR-U01');
  const io = () => { const o = { out: '', err: '' }; return [o, { out: { write: (s) => { o.out += s; } }, err: { write: (s) => { o.err += s; } } }]; };
  let [o, s] = io();
  assert.equal(await main(['scan', dir, '--only', 'FR-U01', '--fail-on', 'medium'], s), 1);
  [o, s] = io();
  assert.equal(await main([dir, '--only', 'FR-U01'], s), 0);
  [o, s] = io();
  assert.equal(await main([dir, '--format', 'sarif', '--fail-on', 'none'], s), 0);
  const sarif = JSON.parse(o.out);
  assert.equal(sarif.version, '2.1.0'); assert.ok(sarif.runs[0].results.length >= 3);
  await assert.rejects(main([dir, '--format', 'xml'], s), /--format/);
});

test('generated and minified code is skipped, counted and named as not checked; hand-written code is read', async () => {
  const { notWrittenHere } = await import('../src/scan/walk.js');
  const { readFileSync } = await import('node:fs');
  const fx = (n) => readFileSync(join(FIXTURES, 'FR-L03', n), 'utf8');
  assert.equal(notWrittenHere(fx('generated-runtime.good.js')), 'generated');
  assert.equal(notWrittenHere(fx('minified-runtime.good.js')), 'minified');
  assert.equal(notWrittenHere(fx('weak-random.bad.ts')), null);
  assert.equal(notWrittenHere('const a = 1;\n'.repeat(50) + `const long = "${'x'.repeat(1200)}";\n`), null); // one long line in a normal file
  const dir = mkdtempSync(join(tmpdir(), 'review-gen-'));
  try {
    writeFileSync(join(dir, 'gen.js'), fx('generated-runtime.good.js'));
    writeFileSync(join(dir, 'min.js'), fx('minified-runtime.good.js'));
    writeFileSync(join(dir, 'share.ts'), fx('weak-random.bad.ts'));
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.file}`), ['FR-L03 share.ts']);
    assert.ok(r.notChecked.some((n) => n.what === '2 generated or minified code files: gen.js, min.js'), JSON.stringify(r.notChecked));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('N203 and N205: generated/prisma and .prisma are skipped and named; any other generated/ folder is read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-gendir-'));
  const plain = "export function c() {\n  const code = Math.random().toString(36).slice(2);\n  return code;\n}\n";
  try {
    mkdirSync(join(dir, 'src', 'generated', 'prisma', 'runtime'), { recursive: true });
    writeFileSync(join(dir, 'src', 'generated', 'prisma', 'runtime', 'client.js'), plain);
    mkdirSync(join(dir, '.prisma', 'client'), { recursive: true });
    writeFileSync(join(dir, '.prisma', 'client', 'index.js'), plain);
    writeFileSync(join(dir, 'src', 'share.js'), plain);
    writeFileSync(join(dir, 'src', 'generated', 'links.ts'), plain); // a folder a person named generated/
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.file}:${f.line}`).sort(), ['FR-L03 src/generated/links.ts:2', 'FR-L03 src/share.js:2']);
    assert.ok(r.notChecked.some((n) => n.what === '2 generated or minified code files: .prisma/client/index.js, src/generated/prisma/runtime/client.js'), JSON.stringify(r.notChecked));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('N204: a storage policy that relies on a project function is not checked, named; built-ins alone still raise; auth.uid() passed in counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-b05-'));
  try {
    writeFileSync(join(dir, 'policies.sql'), [
      "create policy \"by function\" on storage.objects for select to authenticated",
      "using (bucket_id = 'files' and public.is_workspace_member(public.workspace_of_object(name)));",
      "create policy \"built-ins only\" on storage.objects for select to authenticated",
      "using (lower(bucket_id) = 'files');",
      "create policy \"uid passed in\" on storage.objects for select to authenticated",
      "using (is_member(auth.uid(), (storage.foldername(name))[1]));",
      "create policy \"catalog\" on storage.objects for select to authenticated",
      "using (bucket_id = pg_catalog.concat('pub', 'lic'));",
    ].join('\n'));
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.line}`), ['FR-B05 3', 'FR-B05 7']);
    const nc = r.notChecked.filter((n) => /^FR-B05 at policies\.sql:1$/.test(n.what));
    assert.equal(nc.length, 1, JSON.stringify(r.notChecked));
    assert.match(nc[0].reason, /public\.is_workspace_member, public\.workspace_of_object/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('N205: a header a person wrote is not a generated mark; tool marks are; over 20 skipped paths, 20 are named and the rest counted', async () => {
  const { notWrittenHere } = await import('../src/scan/walk.js');
  assert.equal(notWrittenHere('// Do not edit this file without asking the security team.\nconst a = 1;\n'), null);
  assert.equal(notWrittenHere('// This file was automatically generated, then edited by hand.\nconst a = 1;\n'), null);
  for (const h of ['// @generated', '// Code generated by protoc-gen-go. DO NOT EDIT.', '/* !!! This is code generated by Prisma. Do not edit directly. !!! */', '// Generated by the protocol buffer compiler.  DO NOT EDIT!']) assert.equal(notWrittenHere(`${h}\nconst a = 1;\n`), 'generated', h);
  const dir = mkdtempSync(join(tmpdir(), 'review-many-'));
  try {
    mkdirSync(join(dir, '__generated__'));
    for (let i = 0; i < 23; i++) writeFileSync(join(dir, '__generated__', `q${String(i).padStart(2, '0')}.js`), 'export const a = 1;\n');
    const r = scan(dir, { ignores: [] });
    const nc = r.notChecked.find((n) => /generated or minified/.test(n.what));
    assert.match(nc.what, /^23 generated or minified code files: __generated__\/q00\.js, .*__generated__\/q19\.js and 3 more$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('FR-U04 says how the project signs its downloads: as an attachment, without asking for one, or not readable', async () => {
  const { signedDownloads } = await import('../src/scan/detectors.js');
  const how = (text, kind = 'js') => signedDownloads({ rel: 'd.ts', kind, text }).map((d) => d.how);
  for (const o of ['{ download: true }', "{ download: 'report.pdf' }", '{ transform: { width: 10 }, download: `${name}.pdf` }']) assert.deepEqual(how(`b.createSignedUrl(path, 60, ${o})`), ['attachment'], o);
  for (const o of ['', ', {}', ', { download: false }', ", { download: '' }", ', { download: null }', ', { transform: { download: true } }']) assert.deepEqual(how(`b.createSignedUrl(path, 60${o})`), ['inline'], o);
  for (const o of ['options', '{ ...options }', '{ [key]: true }']) assert.deepEqual(how(`b.createSignedUrl(path, 60, ${o})`), ['unknown'], o);
  for (const o of ['{ download }', '{ download: asFile }', '{ download: file.name }', '{ download: data.file_name }', '{ download: `${name}` }', "{ download: 'a' + b + 'c' }", "{ download: save ? 'a' : '' }"]) assert.deepEqual(how(`b.createSignedUrl(path, 60, ${o})`), ['variable'], o);
  assert.deepEqual(how('b.createSignedUrls(paths, 60, { download: true })'), ['attachment']);
  const after = (code, o = '') => how(`const { data } = await b.createSignedUrl(path, 60${o});\n${code}`);
  for (const c of ["url.searchParams.delete('download')", "url.search = ''", "const save = (link, n) => link + '&download=' + n", "return data.signedUrl + extra", "return `${data.signedUrl}&download=${n}`", "return `${data.signedUrl}${extra}`", "return data.signedUrl.replace(a, b)", "const u = data.signedUrl;\nreturn u + extra", "const { signedUrl: link } = data;\nreturn link.concat(extra)"]) assert.deepEqual(after(c, ', { download: true }'), ['changed'], c);
  for (const c of ['return data.signedUrl', 'return { url: data.signedUrl }', "const q = url.searchParams.get('download')", 'return `<a href="${data.signedUrl}">`', "// url.searchParams.set('download', n)"]) assert.deepEqual(after(c), ['inline'], c);
  assert.deepEqual(how('// b.createSignedUrl(path, 60, { download: true })\nb.createSignedUploadUrl(path)'), []);
  const s3 = (p) => how(`getSignedUrl(s3, new GetObjectCommand({ Bucket: 'b', Key: k${p} }), { expiresIn: 60 })`);
  assert.deepEqual(s3(", ResponseContentDisposition: 'attachment'"), ['attachment']);
  assert.deepEqual(s3(', ResponseContentDisposition: `attachment; filename="${n}"`'), ['attachment']);
  assert.deepEqual(s3(", ResponseContentDisposition: 'inline'"), ['inline']);
  assert.deepEqual(s3(''), ['inline']);
  assert.deepEqual(s3(', ResponseContentDisposition: disposition'), ['unknown']);
  assert.deepEqual(how('s3.send(new GetObjectCommand({ Bucket: b, Key: k }))'), []); // read on the server, not signed

  // Only the command that is signed counts, not every one in a file that signs something.
  const get = 'new GetObjectCommand({ Bucket: b, Key: k })'; const put = 'new PutObjectCommand({ Bucket: b, Key: k })';
  for (const [code, expected] of [
    [`getSignedUrl(s3, ${put});\ns3.send(${get});`, []],
    [`const command = ${get};\nawait s3.send(command);\nconst c2 = ${put};\ngetSignedUrl(s3, c2);`, []],
    [`const a = () => { const command = ${get}; return s3.send(command); };\nconst z = () => { const command = ${put}; return getSignedUrl(s3, command); };`, []],
    [`const a = () => { const command = ${put}; return s3.send(command); };\nconst z = () => { const command: Cmd = ${get}; return getSignedUrl(s3, command as any, { expiresIn: 60 }); };`, ['inline']],
    [`getSignedUrl(s3, ${put});\nreturn getSignedUrl(s3, ${get}, { expiresIn: 60 });`, ['inline']],
    [`getSignedUrl(s3, ${put});\nexport const c = () => ${get};`, ['maybe']],
    [`let command;\nif (d) command = ${get};\nelse command = ${put};\ngetSignedUrl(s3, command);`, ['maybe']],
    [`const command = ${get};\ns3.send(command);\ngetSignedUrl(s3, command);`, ['maybe']],
  ]) assert.deepEqual(how(code), expected, code);

  const upload = "export async function up(file) {\n  return supabase.storage.from('docs').upload(key, file, { contentType: file.type });\n}\n";
  const run = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'review-u04-'));
    try { for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); return scan(dir, { ignores: [] }); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const att = 'export const a = (p) => b.createSignedUrl(p, 60, { download: true });\n';
  const inl = 'export const a = (p) => b.createSignedUrl(p, 60);\n';
  const u04 = (r) => { assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.file}:${f.line} ${f.severity} ${f.status}`), ['FR-U04 up.ts:2 medium suspected']); return r.findings[0].note; };
  assert.equal(u04(run({ 'up.ts': upload })), undefined);
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': att })), 'downloads in this project are signed as an attachment, which the browser saves instead of opening, at down.ts:1');
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': inl })), 'downloads in this project are signed without asking for an attachment, so the browser may open them, at down.ts:1');
  const both = run({ 'up.ts': upload, 'down.ts': att, 'view.ts': inl });
  assert.equal(u04(both), 'downloads in this project are signed without asking for an attachment, so the browser may open them, at view.ts:1; signed as an attachment, which the browser saves instead of opening, at down.ts:1');
  const { renderText } = await import('../src/report.js'); const { renderMarkdown, renderSarif } = await import('../src/format.js');
  for (const text of [renderText(both), renderMarkdown(both), JSON.parse(renderSarif(both)).runs[0].results[0].message.text]) assert.match(text, /[Nn]ote: downloads in this project are signed without asking for an attachment/);
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': "getSignedUrl(s3, p);\nexport const c = (k) => new GetObjectCommand({ Bucket: 'b', Key: k });\n" })), 'downloads in this project are perhaps signed, though scan cannot tell whether the command is signed or only read by the server, at down.ts:2');
  // N216 b: the usual form, a name from the database.
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': 'export const a = (f) => b.createSignedUrl(f.key, 60, { download: f.name });\n' })), 'downloads in this project are signed with a download option set at run time, which asks for an attachment unless its value is empty or false, at down.ts:1');
  // N216 a: download= added to the URL after signing, in the same file or in another one.
  const changed = 'downloads in this project are signed with a URL the code may change afterwards, so scan cannot read how the browser receives them, at down.ts:1';
  const set = (key) => `export const s = (u, f) => {\n  const url = new URL(u);\n  url.searchParams.set('${key}', f.name);\n  return url;\n};\n`;
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': inl + set('download') })), changed);
  assert.equal(u04(run({ 'up.ts': upload, 'down.ts': inl, 'link.ts': set('download') })), changed);
  assert.match(u04(run({ 'up.ts': upload, 'down.ts': inl, 'link.ts': set('page') })), /signed without asking for an attachment/);
  assert.match(u04(run({ 'up.ts': upload, 'down.ts': att, 'link.ts': set('download') })), /signed as an attachment/); // still an attachment
  const other = run({ 'share.js': 'export const c = () => {\n  const code = Math.random().toString(36).slice(2);\n  return code;\n};\n', 'down.ts': att });
  assert.deepEqual(other.findings.map((f) => [f.rule, f.note]), [['FR-L03', undefined]]);
});

test('Python: generated and minified files are skipped and named too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-pygen-'));
  try {
    const line = "s3.put_object(Bucket='b', Key='k', Body=b'', ACL='public-read')\n";
    writeFileSync(join(dir, 'x_pb2.py'), `# Generated by the protocol buffer compiler.  DO NOT EDIT!\n${line}`);
    writeFileSync(join(dir, 'storage.py'), line);
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.map((f) => f.file), ['storage.py']);
    assert.ok(r.notChecked.some((n) => n.what === '1 generated or minified code files: x_pb2.py'), JSON.stringify(r.notChecked));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Python files are read by scan, and listed as read, not as not analysed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-py-'));
  try {
    writeFileSync(join(dir, 'storage.py'), "s3.put_object(Bucket='b', Key='k', Body=b'', ACL='public-read')\n");
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['FR-B03 storage.py:1']);
    assert.ok(r.checked.some((c) => /\(python\)/.test(c)), r.checked.join(' | '));
    assert.ok(!r.notChecked.some((n) => /Python/.test(n.what)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Python FR-T01 is judged per call: an attachment in one view does not hide an inline file in another', () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-py-t01-'));
  const lines = (name, src) => { writeFileSync(join(dir, name), src); };
  try {
    lines('dj.py', [
      'from django.http import FileResponse',
      'def a(request, doc):',
      '    return FileResponse(doc.file.open("rb"), as_attachment=True)',
      'def b(request, doc):',
      '    return FileResponse(doc.file.open("rb"), as_attachment=False)',
      'def c(request, doc):',
      '    return FileResponse(doc.file.open("rb"))',
    ].join('\n'));
    lines('st.py', [
      'from fastapi.responses import FileResponse',
      'def a(name):',
      '    return FileResponse(f"uploads/{name}", filename=name)',
      'def b(name):',
      '    return FileResponse(f"uploads/{name}", filename=name, content_disposition_type="inline")',
      'def c(name):',
      '    return FileResponse(f"uploads/{name}", content_disposition_type="attachment")',
    ].join('\n'));
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.filter((f) => f.rule === 'FR-T01').map((f) => `${f.file}:${f.line}`).sort(), ['dj.py:5', 'dj.py:7', 'st.py:5']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a long read says on stderr which folder it is reading, and the report is the same', async () => {
  const dir = join(FIXTURES, 'FR-B03');
  const run = async (extra, args = [dir, '--format', 'json', '--fail-on', 'none']) => {
    const o = { out: '', err: '' };
    const code = await main(['scan', ...args], { out: { write: (s) => { o.out += s; } }, err: { write: (s) => { o.err += s; } }, ...extra });
    return Object.defineProperty(o, 'code', { value: code, enumerable: true });
  };
  const quick = await run({});
  assert.equal(quick.err, ''); assert.equal(quick.code, 0); assert.ok(JSON.parse(quick.out).findings.length > 0);
  const slow = await run({ slowAfterMs: 0, env: {} }); // not the runner's own: CI has GITHUB_ACTIONS set
  assert.match(slow.err, new RegExp(`^Still reading ${dir} after \\d+ s, \\d+ files so far: a large folder takes a while\\. Ctrl-C stops it`));
  assert.equal(slow.err.split('\n').length, 2, 'said once');
  assert.equal(slow.out, quick.out); assert.equal(slow.code, quick.code);
  const say = async (files) => { let e = ''; (await import('../src/cli.js')).sayingSlow('.', { err: { write: (s) => { e += s; } }, env: {} })(12, files); return e; };
  assert.match(await say(1), / after 12 s, 1 file so far: /); assert.match(await say(0), / 0 files so far: /); assert.match(await say(2), / 2 files so far: /);
  // In a GitHub job there is no Ctrl-C to press.
  const job = await run({ slowAfterMs: 0, env: { GITHUB_ACTIONS: 'true' } });
  assert.match(job.err, /a large folder takes a while\. A smaller folder makes it shorter\.\n$/); assert.doesNotMatch(job.err, /Ctrl-C/);
  assert.equal(job.out, quick.out);
  // A read that ends first says nothing, then or later: the timer goes with it, and the process is not kept.
  const early = await run({ slowAfterMs: 400 });
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(early.err, '');
  // An error inside the read is still a usage error, with its own message.
  const bad = join(mkdtempSync(join(tmpdir(), 'review-slow-')), 'bad.json'); writeFileSync(bad, '{ nope');
  await assert.rejects(run({}, [dir, '--config', bad]), (e) => e instanceof UsageError && /not valid JSON/.test(e.message));
});

// 06 on PR 2, O2: the owner word starts the name, so a column that only ends in one is not an owner.
test('FR-O01 owner names: the owner word starts the name', async () => {
  const { ownerName } = await import('../src/scan/ownership.js');
  for (const n of ['owner_id', 'ownerId', 'workspace_id', 'uploaded_by', 'created_by', 'tenantId', 'orgId', 'userId', 'teamId', 'accountId', 'projectId', 'created_by_user_id', 'uploader_id', 'workspace', 'User', 'TeamMember']) assert.ok(ownerName(n), n);
  for (const n of ['storageAccount', 'storage_account', 'namespace', 'bucket_namespace', 'subgroup', 'coauthor_note', 'size']) assert.ok(!ownerName(n), n);
});

// 06 on PR 2, O3: migrations replayed in path order; a later DROP COLUMN counts; schemas stay apart.
test('FR-O01 across migrations: path order, a later drop of the owner column, schemas kept apart', () => {
  const create = 'create table files (\n  id uuid primary key,\n  storage_key text not null\n);\n';
  const owned = (s = '') => `create table ${s}files (\n  id uuid primary key,\n  storage_key text not null,\n  owner_id uuid not null\n);\n`;
  const run = (tree, ignores = []) => {
    const dir = mkdtempSync(join(tmpdir(), 'review-o3-'));
    try {
      for (const [rel, text] of Object.entries(tree)) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), text); }
      const r = scan(dir, { ignores, only: ['FR-O01'] });
      return { got: r.findings.map((f) => `${f.file}:${f.line}`), suppressed: r.suppressed.length };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const add = 'alter table files add column owner_id uuid not null;\n'; const drop = '\nalter table files drop column if exists owner_id;\n';
  for (const [want, name, tree] of [
    [[], 'added later', { 'm/001.sql': create, 'm/002.sql': add }],
    [['m/001.sql:1'], 'added, then dropped', { 'm/001.sql': create, 'm/002.sql': add, 'm/003.sql': drop }],
    [[], 'dropped, then added: path order, not the order found', { 'm/003.sql': add, 'm/002.sql': drop, 'm/001.sql': create }],
    [['m/002.sql:2'], 'created with it, then dropped', { 'm/001.sql': owned(), 'm/002.sql': drop }],
    [['m/002.sql:1'], 'created with it, then renamed away', { 'm/001.sql': owned(), 'm/002.sql': 'alter table files rename column owner_id to legacy;\n' }],
    [[], 'renamed to another owner name', { 'm/001.sql': owned(), 'm/002.sql': 'alter table files rename column owner_id to workspace_id;\n' }],
    [[], 'one of two dropped', { 'm/001.sql': owned().replace('owner_id uuid not null', 'owner_id uuid not null,\n  workspace_id uuid'), 'm/002.sql': drop }],
    [['a.sql:1'], 'another schema\'s table is another table', { 'a.sql': create.replace('files', 'app.files'), 'b.sql': add.replace('files', 'other.files') }],
    [[], 'public.files is files', { 'a.sql': create.replace('files', 'public.files'), 'b.sql': add }],
    [['b.sql:2'], 'app.files dropped, other.files keeps its own', { 'a.sql': owned('app.') + owned('other.'), 'b.sql': drop.replace('files', 'app.files') }],
    [[], 'a down migration is not replayed', { 'm/001_files.up.sql': owned(), 'm/002_more.down.sql': drop, 'm/002_more.up.sql': 'select 1;\n' }],
    [[], 'not a table of files', { 'a.sql': 'alter table users add column team_id uuid;\nalter table users drop column team_id;\n' }],
  ]) assert.deepEqual(run(tree).got, want, name);
  assert.deepEqual(run({ 'm/001.sql': owned(), 'm/002.sql': drop }, [{ rule: 'FR-O01', path: 'm/002.sql', reason: 'the owner moved to a join table' }]), { got: [], suppressed: 1 });
});

test('test, fixture and seed code is skipped and counted; --include-tests reads it', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'review-tests-'));
  try {
    const token = "export const link = { token: Math.random().toString(36).slice(2) };\n";
    for (const rel of ['e2e/share.spec.ts', 'packages/app-tests/a.ts', 'scripts/native-tests/b.ts', 'server/integration-test/c.ts', 'packages/app-fixtures/d.ts', 'e2e/app/login/page.ts', 'tests/app/x/route.ts', 'prisma/seed/seed.ts', 'src/share.test.ts', 'api/tests/test_share.py']) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), rel.endsWith('.py') ? 'import boto3\ns3 = boto3.client("s3")\npost = s3.generate_presigned_post(Bucket="b", Key=key)\n' : token);
    }
    mkdirSync(join(dir, 'src/latest'), { recursive: true });
    writeFileSync(join(dir, 'src/latest/share.ts'), token); // "latest" is no test folder
    // Files the app serves are read inside a tests folder too (06 on PR 13).
    const served = ['app/api/tests/route.ts', 'app/specs/page.tsx', 'e2e/pages/api/share.ts', 'src/app/e2e/route.ts'];
    // A prefixed singular folder name is a feature of the app, read (second cold pass).
    const feature = ['src/pages/send-campaign-test/page.tsx', 'src/ab-test/flags.ts'];
    for (const rel of feature) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), token); }
    // A Playwright page object is test code: page.* and route.* count as served only below app/.
    for (const rel of ['e2e/pages/login/page.ts', 'playwright/page.ts', 'tests/route.ts']) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), token); }
    for (const rel of served) { mkdirSync(join(dir, rel, '..'), { recursive: true }); writeFileSync(join(dir, rel), token); }
    const r = scan(dir, { ignores: [] });
    assert.deepEqual(r.findings.filter((f) => f.rule === 'FR-L03').map((f) => f.file).sort(), [...served, ...feature, 'src/latest/share.ts'].sort());
    assert.ok(r.notChecked.some((n) => /^13 test, fixture or seed code files/.test(n.what) && /--include-tests/.test(n.reason)), JSON.stringify(r.notChecked));
    const all = scan(dir, { ignores: [], includeTests: true });
    // The twelve TypeScript test files, the four served files, the two feature folders and
    // src/latest; the Python test file raises FR-U03 only when read.
    assert.equal(all.findings.filter((f) => f.rule === 'FR-L03').length, 19);
    assert.ok(!r.findings.some((f) => f.file === 'api/tests/test_share.py'));
    assert.ok(all.findings.some((f) => f.rule === 'FR-U03' && f.file === 'api/tests/test_share.py'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an ignore file that cannot be read is reported by its error code, not as invalid JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ignore-dir-'));
  try {
    // a folder where the file should be: reading it fails with EISDIR, which is not a JSON error
    mkdirSync(join(dir, 'cfg'));
    const { loadIgnores } = await import('../src/scan/index.js');
    assert.throws(() => loadIgnores(dir, join(dir, 'cfg')), (e) => e instanceof UsageError && /: cannot read it \(EISDIR\)$/.test(e.message));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('FR-U04 is a note only when the receiver of files.put is a name from @filelayer/core (N14)', async () => {
  const { scan } = await import('../src/scan/index.js');
  const dir = mkdtempSync(join(tmpdir(), 'fr-u04-n14-'));
  const put = (recv) => `  await ${recv}.files.put(body, { contentType: req.headers['content-type'] });\n`;
  const fn = (recv) => `export async function up(req, body) {\n${put(recv)}}\n`;
  try {
    // receivers from the library: a note each
    writeFileSync(join(dir, 'quick.ts'), `import { Filelayer } from '@filelayer/core';\nconst fl = await Filelayer.quickstart();\n${fn('fl')}`);
    writeFileSync(join(dir, 'typed.ts'), `import { Filelayer as FL, type Options } from '@filelayer/core';\nconst files: FL = new FL(pool, storage);\n${fn('files')}`);
    writeFileSync(join(dir, 'ns.ts'), `import * as core from '@filelayer/core';\nconst fl = core.Filelayer.quickstart();\n${fn('fl')}`);
    writeFileSync(join(dir, 'req.js'), `const { Filelayer } = require('@filelayer/core');\nconst fl = new Filelayer(pool, storage);\n${fn('fl')}`);
    writeFileSync(join(dir, 'mixed.ts'), `import Core, * as ns from '@filelayer/core';\nconst fl = new Core(pool, storage);\n${fn('fl')}`);
    // the file imports the library, but this put is not on a name from it: findings
    // a name imported only as a type is not a value from the library
    writeFileSync(join(dir, 'typeonly.ts'), `import type { Filelayer } from '@filelayer/core';\nconst fl = new Filelayer(pool, storage);\n${fn('fl')}`);
    writeFileSync(join(dir, 'other.ts'), `import { Filelayer } from '@filelayer/core';\nimport { store } from './store';\nconst fl = new Filelayer(pool, storage);\n${fn('store')}`);
    // a module-level fl from the library does not make this.fl one
    writeFileSync(join(dir, 'this.ts'), `import { Filelayer } from '@filelayer/core';\nconst fl = new Filelayer(pool, storage);\nexport class Up {\n  async up(req, body) {\n  ${put('this.fl')}  }\n}\n`);
    writeFileSync(join(dir, 'param.ts'), `import type { Filelayer } from '@filelayer/core';\nexport async function up(fl, req, body) {\n${put('fl')}}\n`);
    const r = await scan(dir, {});
    assert.deepEqual(r.findings.filter((f) => f.rule === 'FR-U04').map((f) => f.file).sort(), ['other.ts', 'param.ts', 'this.ts', 'typeonly.ts']);
    assert.deepEqual(r.notes.filter((n) => n.startsWith('FR-U04')).map((n) => n.split(':')[0].replace('FR-U04 at ', '')).sort(), ['mixed.ts', 'ns.ts', 'quick.ts', 'req.js', 'typed.ts']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('FR-U04 in files.put of @filelayer/core is a note, not a finding; the same type in another put is a finding', async () => {
  const { scan } = await import('../src/scan/index.js');
  const dir = mkdtempSync(join(tmpdir(), 'fr-u04-core-'));
  try {
    const core = "import { Filelayer } from '@filelayer/core';\nconst fl = new Filelayer(pool, storage);\nexport async function up(req, body, user) {\n  const file = await fl.files.put(body, {\n    owner: user,\n    contentType: req.headers['content-type'] ?? 'application/octet-stream',\n  });\n  return file.id;\n}\n";
    writeFileSync(join(dir, 'core.ts'), core);
    // the same line, outside files.put, in a file that also imports the library
    writeFileSync(join(dir, 'other.ts'), "import { Filelayer } from '@filelayer/core';\nimport { PutObjectCommand } from '@aws-sdk/client-s3';\nexport async function up(req, s3, key, body) {\n  await fl.files.put(body, { owner: 'a' });\n  await s3.send(new PutObjectCommand({ Bucket: 'b', Key: key, Body: body, ContentType: req.headers['content-type'] }));\n}\n");
    // files.put without the library's import: another library's put, so a finding
    writeFileSync(join(dir, 'nolib.ts'), "import { store } from './store';\nexport async function up(req, body) {\n  await store.files.put(body, { contentType: req.headers['content-type'] });\n}\n");
    const r = await scan(dir, {});
    assert.deepEqual(r.findings.filter((f) => f.rule === 'FR-U04').map((f) => `${f.file}:${f.line}`).sort(), ['nolib.ts:3', 'other.ts:5']);
    const notes = r.notes.filter((n) => n.startsWith('FR-U04'));
    assert.deepEqual(notes, ["FR-U04 at core.ts:6, not a finding: contentType: req.headers['content-type'] ?? 'application/octet-stream' comes from the request, in files.put of @filelayer/core. Filelayer's delivery never serves an active type, such as HTML, SVG, XML or script, inline. Any other type is served as the client declared it when it is a plain type/subtype, and as application/octet-stream otherwise. When Filelayer serves the bytes it adds nosniff; when it redirects, the type and the disposition are signed into the URL. Not covered if the app serves the bytes itself or builds its own signed URL."]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 06 on D226: a tree built to be huge cannot make one scan hold it all in memory. Past a total of
// files or bytes read, the walk stops and the report names where; what it read is still reviewed.
test('scan stops after the most files or bytes one scan reads, and says where', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scan-limits-'));
  try {
    mkdirSync(join(dir, 'a')); mkdirSync(join(dir, 'b'));
    for (const n of ['1', '2', '3']) writeFileSync(join(dir, 'a', `${n}.ts`), "export const x = 1;\n");
    writeFileSync(join(dir, 'b', 'route.ts'), readFileSync(new URL('../demo/app/api/files/route.ts', import.meta.url), 'utf8'));
    const all = scan(dir);
    assert.equal(all.target.files, 4);
    assert.ok(all.findings.some((f) => f.file === 'b/route.ts'));
    assert.ok(!all.notChecked.some((n) => /stopped reading after/.test(n.reason)));
    const byFiles = scan(dir, { limits: { files: 2, bytes: 1e9, entries: 1e9 } });
    assert.equal(byFiles.target.files, 2);
    const nf = byFiles.notChecked.find((n) => /stopped reading after/.test(n.reason));
    assert.ok(nf, JSON.stringify(byFiles.notChecked));
    assert.equal(nf.what, "a/3.ts and every file after it in the folder's order");
    assert.match(nf.reason, /^stopped reading after 2 files and 0 MB read, the most one scan looks at \(2 files\); scan a smaller folder$/);
    assert.ok(!byFiles.findings.some((f) => f.file === 'b/route.ts'), 'nothing after the stop is read, in a later folder either');
    const byBytes = scan(dir, { limits: { files: 1e9, bytes: 50, entries: 1e9 } });
    assert.equal(byBytes.target.files, 2);
    assert.match(byBytes.notChecked.find((n) => /stopped reading after/.test(n.reason)).reason, /\(0 MB\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 06 on PR 28: what the walk skips counts too. A tree of only test files keeps no file, so the file
// and byte limits never come, and every name it looks at still costs memory.
test('scan stops after the most entries one scan looks at, kept or skipped, and keeps only the skipped paths it shows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scan-entries-'));
  try {
    mkdirSync(join(dir, 'a__tests__')); mkdirSync(join(dir, 'b', '__tests__'), { recursive: true });
    for (let i = 0; i < 10; i++) writeFileSync(join(dir, 'a__tests__', `t${i}.test.ts`), 'export {};\n');
    for (let i = 0; i < 15; i++) writeFileSync(join(dir, 'b', '__tests__', `t${String(i).padStart(2, '0')}.test.ts`), 'export {};\n');
    for (let i = 0; i < 30; i++) { mkdirSync(join(dir, 'c', `p${String(i).padStart(2, '0')}`, '__generated__'), { recursive: true }); writeFileSync(join(dir, 'c', `p${String(i).padStart(2, '0')}`, '__generated__', 'g.ts'), 'export {};\n'); }
    const all = scan(dir, { limits: { files: 1e9, bytes: 1e9, entries: 1e9 } });
    assert.equal(all.target.files, 0);
    assert.match(all.notChecked.find((n) => /generated or minified/.test(n.what)).what, /^30 generated or minified code files: c\/p00\/__generated__\/g\.ts, .* and 10 more$/);
    assert.match(all.notChecked.find((n) => /test, fixture/.test(n.what)).what, /^25 test, fixture or seed code files, in a__tests__, b\/__tests__$/);
    // 3 at the top, 10 in a__tests__, 1 in b: 14 looked at, and b/__tests__ has 15 more names than the 6 left.
    for (let run = 0; run < 3; run++) {
      const r = scan(dir, { limits: { files: 1e9, bytes: 1e9, entries: 20 } });
      const st = r.notChecked.find((n) => /stopped reading after/.test(n.reason));
      assert.ok(st, JSON.stringify(r.notChecked));
      assert.equal(st.what, "b/__tests__/ and every file after it in the folder's order");
      assert.match(st.reason, /\(20 files and folders\)/);
      assert.match(r.notChecked.find((n) => /test, fixture/.test(n.what)).what, /^10 test, fixture or seed code files, in a__tests__$/);
    }
    // At most testDirs folders of tests are kept; past them the report says "more than".
    const few = scan(dir, { limits: { files: 1e9, bytes: 1e9, entries: 1e9, testDirs: 1 } });
    assert.match(few.notChecked.find((n) => /test, fixture/.test(n.what)).what, /^25 test, fixture or seed code files, in a__tests__ and other folders$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 06 on PR 28: the folders of skipped tests are kept up to limits.testDirs; the count stays exact and
// the report says how many more it kept beyond the 10 it shows.
test('of skipped tests, the walk keeps the exact count and at most limits.testDirs folders', async () => {
  const { walk } = await import('../src/scan/walk.js');
  const dir = mkdtempSync(join(tmpdir(), 'scan-testdirs-'));
  try {
    for (let i = 0; i < 13; i++) { mkdirSync(join(dir, `m${String(i).padStart(2, '0')}`, '__tests__'), { recursive: true }); for (const n of ['a', 'b']) writeFileSync(join(dir, `m${String(i).padStart(2, '0')}`, '__tests__', `${n}.test.ts`), 'export {};\n'); }
    const { stats } = walk(dir, () => {}, { limits: { files: 1e9, bytes: 1e9, entries: 1e9, testDirs: 12 } });
    assert.equal(stats.tests.count, 26);
    assert.equal(stats.tests.dirs.size, 12);
    assert.equal(stats.tests.moreDirs, true);
    const r = scan(dir, { limits: { files: 1e9, bytes: 1e9, entries: 1e9, testDirs: 12 } });
    assert.match(r.notChecked.find((n) => /test, fixture/.test(n.what)).what, /^26 test, fixture or seed code files, in m00\/__tests__, .*m09\/__tests__ and more than 2 more folders$/);
    const all = scan(dir);
    assert.match(all.notChecked.find((n) => /test, fixture/.test(n.what)).what, / and 3 more folders$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
