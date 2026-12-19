// Good code beside bad code never hides it (N222, N226, N227). For every detector: its bad fixture
// with good ones before and after it in the same file. It must still be raised, on its own lines, and
// the good ones must add nothing. The good ones are every good fixture of the rule, then of any rule,
// that the detector reads, so one added tomorrow is in the test too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DETECTORS, runOn } from '../src/scan/detectors.js';
import { listFixtures } from './fixtures.js';

const KIND = { ts: 'js', tsx: 'js', js: 'js', py: 'python', tf: 'terraform', json: 'json', yaml: 'yaml', sql: 'sql', rules: 'firebase' };
const fixtures = listFixtures().map((f) => ({ ...f, lang: KIND[f.name.split('.').pop()], text: readFileSync(f.path, 'utf8').trimEnd() }));
const read = (d, lang, text) => { const r = runOn(d.run, { rel: 'x', kind: lang, text }); assert.equal(r.cut, null); return r.hits.filter((h) => !h.notChecked); };
const SEPARATOR = { yaml: '\n---\n' };

for (const d of DETECTORS) test(`${d.id}: good code before and after does not hide the bad`, () => {
  const bad = fixtures.find((f) => f.rule === d.rule && f.kind === 'bad' && f.key === d.id.split('/')[1]);
  // Not the generated files (scan skips them whole), nor a fixture of another web framework.
  const framework = (f) => /\b(?:from|import)\s+(django|fastapi|starlette)\b/.exec(f.text)?.[1].replace('starlette', 'fastapi');
  const good = fixtures.filter((f) => f.kind === 'good' && f.lang === bad.lang && !(framework(f) && framework(bad) && framework(f) !== framework(bad)) && !read(d, f.lang, f.text).length);
  const same = good.filter((f) => f.rule === d.rule);
  assert.ok(same.length, `${d.rule} has no good ${bad.lang} fixture to stand beside ${bad.name}`);
  const alone = read(d, bad.lang, bad.text).map((h) => h.line); assert.ok(alone.length);
  for (const [which, list] of [['of its rule', same], ['of every rule', good]]) for (const [b, a] of [[list, list], [list, []], [[], list]]) {
    let text; let shift;
    if (bad.lang === 'json') { // one document: each fixture is an element of a list
      const before = b.map((f) => `${f.text},\n`).join(''); text = `[\n${before}${bad.text}${a.map((f) => `,\n${f.text}`).join('')}\n]`; shift = `[\n${before}`;
    } else { const sep = SEPARATOR[bad.lang] ?? '\n'; shift = b.map((f) => f.text + sep).join(''); text = [shift + bad.text, ...a.map((f) => f.text)].join(sep); }
    const n = shift.split('\n').length - 1;
    assert.deepEqual(read(d, bad.lang, text).map((h) => h.line), alone.map((l) => l + n), `good fixtures ${which}, ${b.length} before and ${a.length} after`);
  }
});

const B01 = DETECTORS.find((d) => d.id === 'FR-B01/policy');
const verdict = (kind, text, d = B01) => { const { hits } = runOn(d.run, { rel: 'x', kind, text }); return hits.map((h) => (h.notChecked ? 'N' : 'R')).join(''); };
const READ = { Sid: 'PublicRead', Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::uploads/*' };
const TLS = { Sid: 'DenyInsecureTransport', Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: 'arn:aws:s3:::uploads/*', Condition: { Bool: { 'aws:SecureTransport': 'false' } } };
const json = (...Statement) => JSON.stringify({ Version: '2012-10-17', Statement }, null, 2);
const yaml = (...list) => `Resources:\n  P:\n    Type: AWS::S3::BucketPolicy\n    Properties:\n      PolicyDocument:\n        Statement:\n${list.join('\n')}\n`;
const yRead = '          - Effect: Allow\n            Principal: "*"\n            Action:\n              - s3:GetObject\n            Resource: !Sub "${B.Arn}/*"';
const yTls = '          - Sid: Tls\n            Effect: Deny\n            Principal: "*"\n            Action: "s3:*"\n            Resource: !Sub "${B.Arn}/*"\n            Condition:\n              Bool:\n                aws:SecureTransport: false';
const tRead = 'statement {\n  actions = ["s3:GetObject"]\n  principals {\n    type = "*"\n    identifiers = ["*"]\n  }\n  resources = ["${aws_s3_bucket.u.arn}/*"]\n}';
const tTls = 'statement {\n  effect = "Deny"\n  actions = ["s3:*"]\n  principals {\n    type = "*"\n    identifiers = ["*"]\n  }\n  condition {\n    test = "Bool"\n    variable = "aws:SecureTransport"\n    values = ["false"]\n  }\n}';
const doc = (...s) => `data "aws_iam_policy_document" "p" {\n${s.join('\n')}\n}`;
const hcl = (...s) => `policy = jsonencode({ Statement = [${s.join(', ')}] })`;
const hRead = '{ Effect = "Allow", Principal = { AWS = "*" }, Action = ["s3:GetObject"], Resource = "${aws_s3_bucket.u.arn}/*" }';
const hTls = '{ Effect = "Deny", Principal = "*", Action = "s3:*", Resource = "x", Condition = { Bool = { "aws:SecureTransport" = "false" } } }';
for (const [want, name, kind, text] of [
  ['R', 'public read and DenyInsecureTransport (N226)', 'json', json(READ, TLS)], ['R', 'the Deny first', 'json', json(TLS, READ, TLS)], ['R', 'on one line', 'json', JSON.stringify({ Statement: [TLS, READ] })],
  ['', 'only the Deny', 'json', json(TLS)], ['N', 'a Condition that may limit who', 'json', json({ ...READ, Condition: { IpAddress: { 'aws:SourceIp': '10.0.0.0/8' } } })],
  ['R', 'a Condition only on TLS', 'json', json({ ...READ, Condition: { Bool: { 'aws:SecureTransport': 'true' } } })], ['N', 'NotAction', 'json', json({ ...READ, Action: undefined, NotAction: 's3:DeleteObject' })],
  ['R', 's3:Get*', 'json', json({ ...READ, Action: ['s3:ListBucket', 's3:Get*'] })], ['R', 'Action *', 'json', json({ ...READ, Action: '*' })], ['', 'only ListBucket', 'json', json({ ...READ, Action: 's3:ListBucket' })],
  ['R', 'one of several principals', 'json', json({ ...READ, Principal: { AWS: ['arn:aws:iam::123456789012:root', '*'] } })], ['', 'one account', 'json', json({ ...READ, Principal: { AWS: 'arn:aws:iam::123456789012:root' } })],
  ['R', 'everyone but a list', 'json', json({ ...READ, Principal: undefined, NotPrincipal: { AWS: 'arn:aws:iam::123456789012:root' } })], ['N', 'policy as text', 'json', JSON.stringify({ Policy: JSON.stringify({ Statement: [READ] }) })],
  ['', 'a public queue', 'json', json({ ...READ, Action: '*', Resource: 'arn:aws:sqs:us-east-1:123456789012:q' })],
  ['R', 'YAML', 'yaml', yaml(yTls, yRead, yTls)], ['', 'YAML, only the Deny', 'yaml', yaml(yTls)], ['N', 'YAML, Condition', 'yaml', yaml(`${yRead}\n            Condition:\n              StringEquals:\n                aws:SourceVpce: vpce-1`, yTls)],
  ['R', 'YAML, AWS list', 'yaml', yaml(yRead.replace('Principal: "*"', 'Principal:\n              AWS:\n                - "*"'))], ['R', 'YAML, list at the key\'s column', 'yaml', yaml(yRead.replace('              - s3', '            - s3'), yTls)], ['R', 'YAML, flow style', 'yaml', yaml('          - { Effect: Allow, Principal: "*", Action: "s3:GetObject", Resource: "*" }', yTls)],
  ['R', 'Terraform document', 'terraform', doc(tTls, tRead, tTls)], ['', 'Terraform document, only the Deny', 'terraform', doc(tTls)], ['N', 'Terraform document, condition', 'terraform', doc(tRead.replace('resources', 'condition {\n    variable = "aws:SourceVpc"\n  }\n  resources'), tTls)], ['N', 'Terraform document, actions from a variable', 'terraform', doc(tRead.replace('["s3:GetObject"]', 'var.actions'))],
  ['R', 'Terraform jsonencode', 'terraform', hcl(hTls, hRead, hTls)], ['', 'Terraform jsonencode, only the Deny', 'terraform', hcl(hTls)], ['N', 'Terraform jsonencode, effect from a variable', 'terraform', hcl(hRead.replace('"Allow"', 'var.effect'))], ['N', 'Terraform jsonencode, principal from a variable', 'terraform', hcl(hRead.replace('{ AWS = "*" }', 'var.who'))],
  ['R', 'Terraform heredoc', 'terraform', `policy = <<EOF\n${json(TLS, READ)}\nEOF`],
]) test(`bucket policy: ${name}`, () => assert.equal(verdict(kind, text), want));

test('FR-B02 reads every public access block of a template', () => {
  const block = (n, v) => `  ${n}:\n    Type: AWS::S3::Bucket\n    Properties:\n      PublicAccessBlockConfiguration:\n        BlockPublicAcls: true\n        BlockPublicPolicy: ${v}\n`;
  const d = DETECTORS.find((x) => x.id === 'FR-B02/cloudformation');
  assert.equal(verdict('yaml', `Resources:\n${block('A', true)}${block('B', false)}${block('C', true)}${block('D', false)}`, d), 'RR');
});

const js = (id, text) => verdict('js', text, DETECTORS.find((d) => d.id === id));
const route = (body, extra = '') => `app.post('/x', ${extra}async (req, res) => {\n${body}\n});\n`;
const put = 'const url = await getSignedUrl(s3, new PutObjectCommand({ Key: k, ContentType: req.body.type, ContentLength: 1 }));';
test('a check counts where it is used: in the route, its middleware, a function or a schema it names', () => {
  const list = 'const ALLOWED_TYPES = ["image/png"];\n'; const check = 'if (!ALLOWED_TYPES.includes(req.body.type)) return;\n';
  for (const [want, text] of [
    ['', list + route(check + put)], ['R', list + route(check + put) + route(put) + route(check + put)], ['R', list + route(put)],
    ['', `${list}function checkType(t) { if (!ALLOWED_TYPES.includes(t)) throw new Error(); }\n${route(`checkType(req.body.type);\n${put}`)}`],
    ['R', `${list}function checkType(t) { if (!ALLOWED_TYPES.includes(t)) throw new Error(); }\n${route(put)}`],
    ['', `${list}const Body = z.object({ type: z.enum(ALLOWED_TYPES) });\n${route(`Body.parse(req.body);\n${put}`)}`],
    ['', `${list}const onlyImages = (req, res, next) => { if (!ALLOWED_TYPES.includes(req.body.type)) return; next(); };\n${route(put, 'onlyImages, ')}`],
    ['', `${list}export async function POST(req) {\n${check}await Promise.all(files.map(async (f) => { ${put} }));\n}\n`],
    ['R', `${list}export function routes(app) {\n${route(check + put)}${route(put)}}\n`],
    ['R', `${list}class Files {\n  async a(req) { ${check}${put} }\n  async b(req) { ${put} }\n}\n`],
  ]) assert.equal(js('FR-U04/client-type', text), want, text);
});

test('an apostrophe in JSX text or a glob in a string does not hide the code after it', () => {
  const bad = "await supabase.storage.createBucket('docs', { public: true });\n";
  for (const before of ["const a = <p>Don't</p>;\n", "const a = <input accept='image/*' /> ;\n", "const r = /['\"`]/;\n", "const a = <p>Don't</p>; const accept = 'image/*';\n", 'const a = `x ${f(`y`)} z`;\n', 'const u = `${a}//x`;\n', 'const r = /`/g;\n']) assert.equal(js('FR-B04/supabase-js', `${before}${bad}/* end */\n`), 'R', before);
});

test('in Python too, an attachment set in one view does not speak for another', () => {
  const head = 'from django.http import HttpResponse\n\n';
  const good = 'def save(request, pk):\n    f = Document.objects.get(pk=pk).file.open("rb")\n    r = HttpResponse(f, content_type=f.type)\n    r["Content-Disposition"] = "attachment"\n    return r\n\n';
  const bad = 'def view(request, pk):\n    d = Document.objects.get(pk=pk)\n    return HttpResponse(d.file.open("rb"), content_type=d.type)\n\n';
  const helped = `def as_file(r):\n    r["Content-Disposition"] = "attachment"\n    return r\n\n${bad.replace('return HttpResponse(', 'return as_file(HttpResponse(').replace('d.type)', 'd.type))')}`;
  const d = DETECTORS.find((x) => x.id === 'FR-T01/django-http-response');
  assert.deepEqual([good, good + bad + good, bad, helped].map((t) => verdict('python', head + t, d)), ['', 'R', 'R', '']);
});

test('a check in what calls or wraps a function counts if every one of them has it (N231)', () => {
  const list = 'const ALLOWED_TYPES = ["image/png"];\n'; const check = 'if (!ALLOWED_TYPES.includes(req.body.type)) return;\n'; const sign = `async function sign(req) { ${put} return url; }\n`;
  for (const [want, text] of [
    ['', list + sign + route(`${check}await sign(req);`)], ['R', list + sign + route(`${check}await sign(req);`) + route('await sign(req);')], ['R', list + sign],
    ['', `${list}${sign}async function store(req) { return sign(req); }\n${route(`${check}await store(req);`)}`],
  ]) assert.equal(js('FR-U04/client-type', text), want, text);
  const org = 'const org = req.query.workspaceId; createReadStream(org);';
  for (const [want, text] of [
    ['', `const handler = async (req, res) => { ${org} };\nexport default requireMember(handler);\n`], ['R', `const handler = async (req, res) => { ${org} };\nexport default withLogs(handler);\n`],
    ['', `function getOrg(req) { return req.query.workspaceId; }\n${route('const o = getOrg(req); await requireMember(o); createReadStream(o);')}`],
    ['R', `function getOrg(req) { return req.query.workspaceId; }\n${route('const o = getOrg(req); await requireMember(o);')}${route('createReadStream(getOrg(req));')}`],
    ['', `fastify.addHook('preHandler', requireMember);\nfastify.get('/x', async (req) => { ${org} });\n`],
    ['', `@UseGuards(MembershipGuard)\nexport class Files {\n  @Get()\n  async a(req) { ${org} }\n}\n`],
    ['R', `@Controller('files')\nexport class Files {\n  @UseGuards(MembershipGuard)\n  @Get('a')\n  async a(req) { ${org} }\n  @Get('b')\n  async b(req) { ${org} }\n}\n`],
  ]) assert.equal(js('FR-A04/request-workspace', text), want, text);
  const cors = "function corsHeaders(req) {\n  return { 'Access-Control-Allow-Origin': req.headers.get('origin'),\n 'Access-Control-Allow-Credentials': 'true' };\n}\n";
  assert.equal(js('FR-C02/reflected-header', `export ${cors}export function GET(req) { if (!ALLOWED_ORIGINS.includes(req.headers.get('origin'))) return; return corsHeaders(req); }\n`), 'N');
  assert.equal(js('FR-C02/reflected-header', `${cors}export function GET(req) { if (!ALLOWED_ORIGINS.includes(req.headers.get('origin'))) return; return corsHeaders(req); }\n`), '');
  assert.equal(js('FR-C02/reflected-header', `${cors}export function GET(req) { return corsHeaders(req); }\n`), 'R');
});

test('a /* or a // in the visible text of JSX hides nothing, and a real comment still does (N232)', () => {
  const bad = "await supabase.storage.createBucket('docs', { public: true });\n";
  for (const before of ['<p>Only image/* files</p>;\n', '<p>src/* and lib/*</p>;\n', '<p>a/b/**</p>;\n', '<p>https://x.com</p>; ', '<p> /* </p>;\n', '<p>use /* here</p>;\n', '<p>\n  use /* here\n</p>;\n']) assert.equal(js('FR-B04/supabase-js', `const a = ${before}${bad}${before === '<p> /* </p>;\n' ? '' : '/* end */\n'}`), 'R', before);
  assert.equal(js('FR-B04/supabase-js', `const a = <p>a /* <b>x</b></p>;\n${bad}`), 'R', 'nothing closes it');
  for (const text of [`/* ${bad} */`, `const a = b/* ${bad} */;`, `const a = b /* <p>\n${bad}</p> */;`, `x; // ${bad}`, `/* <p>\n${bad}</p> */`, `/* </p> ${bad}*/`, `const a = {/* </p> ${bad}*/};`, `f(1, /* </p> ${bad}*/ 2);`]) assert.equal(js('FR-B04/supabase-js', text), '', text);
  assert.equal(verdict('terraform', 'policy = "{\\"Statement\\":[{\\"Effect\\":\\"Allow\\",\\n\\"Principal\\": {\\"AWS\\": \\"*\\"},\\"Action\\":\\"s3:GetObject\\"}]}"'), 'N');
});

test('an exported function whose callers in the file have the check is listed as not checked, never silent', () => {
  const list = 'const ALLOWED_TYPES = ["image/png"];\n'; const check = 'if (!ALLOWED_TYPES.includes(req.body.type)) return;\n';
  const sign = `async function sign(req) { ${put} return url; }\n`; const call = route(`${check}await sign(req);`); const bare = route('await sign(req);');
  const cls = (mod, exp = 'export ') => `${list}${exp}class Files {\n  ${mod}async sign(req) { ${put} }\n  async add(req) { ${check}return this.sign(req); }\n}\n`;
  for (const [want, text] of [
    ['', list + sign + call], ['N', `${list}export ${sign}${call}`], ['N', `${list}${sign}${call}export { sign };\n`], ['N', `${list}${sign}${call}export { other, sign as signIt };\n`], ['N', `${list}${sign}${call}export default sign;\n`],
    ['N', `${list}${sign}${call}module.exports = { sign };\n`], ['N', `${list}${sign}${call}exports.sign = sign;\n`], ['N', `${list}exports.sign = async (req) => { ${put} };\n${route(`${check}await exports.sign(req);`)}`], ['N', `${list}export const sign = async (req) => { ${put} };\n${call}`],
    ['R', `${list}export ${sign}${call}${bare}`], ['R', `${list}export ${sign}`], ['R', `${list}${sign}export default sign;\n`],
    ['N', `${list}${sign}export async function store(req) { return sign(req); }\n${route(`${check}await store(req);`)}`],
    ['N', cls('')], ['', cls('private ')], ['', cls('', '')], ['N', `${cls('', '')}export { Files };\n`],
    ['', `${list}export function routes(app) {\n${sign}${call}}\n`],
  ]) assert.equal(js('FR-U04/client-type', text), want, text);
  const d = DETECTORS.find((x) => x.id === 'FR-U04/client-type');
  const { hits: [h] } = runOn(d.run, { rel: 'x', kind: 'js', text: `${list}export ${sign}${call}` });
  assert.equal(h.line, 2); assert.match(h.notChecked, /^sign is exported; .* another file may call it without/);
});

test('a name inside a string uses nothing, and a ternary declares nothing (N235)', () => {
  const org = 'const org = req.query.workspaceId; createReadStream(org);';
  assert.equal(js('FR-A04/request-workspace', `function members(o) { if (!isMember(o)) throw new Error(); }\n${route(`log('/members');\n${org}`)}`), 'R');
  assert.equal(js('FR-A04/request-workspace', `function members(o) { if (!isMember(o)) throw new Error(); }\n${route(`members(req.query.workspaceId);\n${org}`)}`), '');
  const cors = "function corsHeaders(req) {\n  return { 'Access-Control-Allow-Origin': req.headers.get('origin'), 'Access-Control-Allow-Credentials': 'true' };\n}\n";
  assert.equal(js('FR-C02/reflected-header', `${cors}export function GET(req) { const ok = ALLOWED_ORIGINS.includes(req.headers.get('origin')); return ok ? corsHeaders(req) : {}; }\n`), '');
  assert.equal(js('FR-A04/request-workspace', `// \`\n/* </p> \` */\n${route(org)}`), 'R', 'a stray backtick in a comment');
});

test('FR-C02 counts middleware that refuses other origins, and not one that only sets headers', () => {
  const bad = "app.get('/x', (req, res) => {\n  res.set({ 'Access-Control-Allow-Origin': req.headers.origin,\n 'Access-Control-Allow-Credentials': 'true' });\n});\n";
  const body = "(req, res, next) => { if (!ALLOWED_ORIGINS.includes(req.headers.origin)) return res.sendStatus(403); next(); }";
  for (const [want, before] of [
    ['R', ''], ['', `app.use(${body});\n`], ['', `const checkOrigin = ${body};\napp.use(checkOrigin);\n`], ['', `function checkOrigin${body.replace(' =>', '')}\napp.use(checkOrigin);\n`], ['R', `const checkOrigin = ${body};\n`],
    ['', `app.use('*', ${body});\n`], ['', `app.use('/', ${body});\n`], ['R', `app.use('/admin', ${body});\n`],
    ['', "fastify.addHook('onRequest', async (req, reply) => { if (!ALLOWED_ORIGINS.includes(req.headers.origin)) throw new Error('origin'); });\n"],
    ['', "app.use(cors({ origin: (o, cb) => (ALLOWED_ORIGINS.includes(o) ? cb(null, true) : cb(new Error('origin'))) }));\n"],
    ['R', 'app.use(cors({ origin: ALLOWED_ORIGINS }));\n'], ['R', "app.use((req, res, next) => { if (!req.user) return res.sendStatus(401); next(); });\nconst a = ALLOWED_ORIGINS.length;\n"],
  ]) assert.equal(js('FR-C02/reflected-header', before + bad), want, before);
});

test('FR-C02: the refusal depends on the list, and the middleware comes before the route (N240)', () => {
  const bad = "app.get('/x', (req, res) => {\n  res.set({ 'Access-Control-Allow-Origin': req.headers.origin,\n 'Access-Control-Allow-Credentials': 'true' });\n});\n";
  const use = (body) => `app.use((req, res, next) => {\n  const origin = req.headers.origin;\n  ${body}\n});\n`; const ok = 'ALLOWED_ORIGINS.includes(origin)';
  for (const [want, body] of [
    ['R', `if (${ok}) res.set('Vary', 'Origin');\n  if (!req.user) return res.sendStatus(401);\n  next();`], ['R', `if (!req.user) return res.sendStatus(401);\n  if (${ok}) res.set('Vary', 'Origin');\n  next();`],
    ['R', `if (${ok}) return next();\n  if (!req.user) return res.sendStatus(401);\n  next();`], ['R', `if (!req.user && !${ok}) return res.sendStatus(403);\n  next();`], ['R', `if (${ok} && !req.user) return res.sendStatus(401);\n  next();`],
    ['R', `if (${ok}) res.set('Vary', 'Origin');\n  verify(req).then(next).catch(() => res.sendStatus(401));`], ['R', `if (${ok}) return res.sendStatus(403);\n  next();`], ['R', `if (!ALLOWED_ORIGINS) throw new Error('no list');\n  next();`], ['R', `if (!${ok}) { if (!req.user) return res.sendStatus(401); }\n  next();`], ['R', `${ok} ? res.sendStatus(403) : next();`],
    ['', `if (origin && !${ok}) return res.status(403).end();\n  next();`], ['', `if (!origin || ${ok}) return next();\n  return res.sendStatus(403);`], ['', `if (${ok}) { next(); } else { res.sendStatus(403); }`], ['', `if (ALLOWED_ORIGINS.indexOf(origin) === -1) {\n    return res.sendStatus(403);\n  }\n  next();`],
    ['', `const known = ${ok};\n  if (!known) return res.sendStatus(403);\n  next();`], ['', `if (!isKnown(origin)) return res.sendStatus(403);\n  next();`], ['', `!${ok} ? res.sendStatus(403) : next();`], ['', `${ok}\n    ? next()\n    : next(new Error('origin'));`],
  ]) assert.equal(js('FR-C02/reflected-header', `function isKnown(o) { return ALLOWED_ORIGINS.includes(o); }\n${use(body)}${bad}`), want, body);
  const good = use(`if (!${ok}) return res.sendStatus(403);\n  next();`); const helper = "function headers(req) { return { 'Access-Control-Allow-Origin': req.headers.origin, 'Access-Control-Allow-Credentials': 'true' }; }\n"; const call = "app.get('/y', (req, res) => { res.set(headers(req)); });\n";
  for (const [want, text] of [['', good + bad], ['R', bad + good], ['', helper + good + call], ['R', helper + call + good], ['R', helper + call + good + call.replace('/y', '/z')]]) assert.equal(js('FR-C02/reflected-header', text), want, text);
});

test('reading middleware for a list takes time in proportion to the file', () => {
  const ok = 'ALLOWED_ORIGINS.includes(origin)'; const d = DETECTORS.find((x) => x.id === 'FR-C02/reflected-header');
  const bad = "app.get('/x', (req, res) => { res.set({ 'Access-Control-Allow-Origin': req.headers.origin, 'Access-Control-Allow-Credentials': 'true' }); });\n";
  for (const unit of [`${ok} ? a : b;\n`, `${ok} `, `if (!${ok}) { `, `if (${ok}) return;\n`]) {
    const started = performance.now(); verdict('js', `app.use((req, res, next) => {\n${unit.repeat(8000)}${unit.includes('{ ') ? '}'.repeat(8000) : ''}});\n${bad}`, d);
    assert.ok(performance.now() - started < 5000, `${unit} took ${Math.round(performance.now() - started)} ms`);
  }
});
