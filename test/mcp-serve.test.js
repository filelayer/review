// The MCP server reads one JSON-RPC message per line and answers in order. One message must never
// stop the answers to the ones after it: in 0.3.0 the line `null`, or `params: null` on tools/call
// or prompts/get, threw inside the queue, the process died, and every request behind it went
// unanswered (D210: "and if two arrive at once?").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable, PassThrough } from 'node:stream';
import { serve, handle } from '../src/mcp/server.js';

async function run(lines, opts) {
  const out = new PassThrough(); let buf = '';
  out.on('data', (d) => { buf += d; });
  await serve(Readable.from(lines.map((l) => l + '\n')), out, opts);
  return buf.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const ping = (id) => JSON.stringify({ jsonrpc: '2.0', id, method: 'ping' });

const BAD = [
  ['null', null, -32600],
  ['5', null, -32600],
  ['[]', null, -32600],
  ['"x"', null, -32600],
  ['{"jsonrpc":"2.0","id":1,"method":"tools/call","params":null}', 1, -32602],
  ['{"jsonrpc":"2.0","id":1,"method":"prompts/get","params":null}', 1, -32602],
  ['{"jsonrpc":"2.0","id":1,"method":"tools/list","params":[1]}', 1, -32602],
];
for (const [line, id, code] of BAD) {
  test(`${line} is answered with ${code}, and the ping after it is answered too`, async () => {
    const r = await run([line, ping(9)]);
    assert.deepEqual(r.map((x) => [x.id, x.error?.code ?? 'ok']), [[id, code], [9, 'ok']]);
  });
}

test('a handler that throws answers -32603 for that message only, and the server goes on in order', async () => {
  const handler = async (msg) => { if (msg.id === 2) throw new Error('boom'); return handle(msg); };
  const logged = [];
  const r = await run([ping(1), ping(2), ping(3)], { handler, log: (t) => logged.push(t) });
  assert.deepEqual(r.map((x) => [x.id, x.error?.code ?? 'ok']), [[1, 'ok'], [2, -32603], [3, 'ok']]);
  // The client gets a fixed phrase; what went wrong goes to stderr only.
  assert.equal(r[1].error.message, 'internal error');
  assert.equal(logged.length, 1); assert.match(logged[0], /boom/);
});

test('an answer that cannot be written as JSON (a BigInt) is an internal error for that id, and 1, 2 and 3 are all answered (06, H1)', async () => {
  const handler = async (msg) => (msg.id === 2 ? { jsonrpc: '2.0', id: 2, result: { n: 10n } } : handle(msg));
  const logged = [];
  const r = await run([ping(1), ping(2), ping(3)], { handler, log: (t) => logged.push(t) });
  assert.deepEqual(r.map((x) => [x.id, x.error?.code ?? 'ok']), [[1, 'ok'], [2, -32603], [3, 'ok']]);
  assert.match(logged.join('\n'), /BigInt/);
});

test('when even the error cannot be written, the next message still runs and serve() still ends', async () => {
  const out = new PassThrough(); let buf = ''; let n = 0;
  const write = out.write.bind(out);
  out.write = (chunk) => { n += 1; if (n === 2 || n === 3) throw new Error('pipe closed'); return write(chunk); };
  out.on('data', (d) => { buf += d; });
  const logged = [];
  await serve(Readable.from([ping(1), ping(2), ping(3)].map((l) => l + '\n')), out, { log: (t) => logged.push(t) });
  assert.deepEqual(buf.split('\n').filter(Boolean).map((l) => JSON.parse(l).id), [1, 3]);
  assert.match(logged.join('\n'), /could not answer/);
});

test('two requests sent together are answered in the order they came, the slow one first', async () => {
  const handler = async (msg) => { if (msg.id === 1) await new Promise((r) => setTimeout(r, 30)); return handle(msg); };
  const r = await run([ping(1), ping(2)], { handler });
  assert.deepEqual(r.map((x) => x.id), [1, 2]);
});

test('a notification without id gets no answer, even a malformed one with an object shape', async () => {
  const r = await run(['{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","method":"tools/call","params":null}', ping(4)]);
  assert.deepEqual(r.map((x) => x.id), [4]);
});

test('the error messages say what is required, not what was received', async () => {
  const r = await run(['null', '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":[1]}']);
  assert.equal(r[0].error.message, 'invalid request: a message must be a JSON object');
  assert.equal(r[1].error.message, 'invalid params: params must be an object');
});
