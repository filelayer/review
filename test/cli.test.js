import { test } from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../src/cli.js';

const capture = () => { const o = { out: '', err: '' }; return { o, io: { out: { write: (s) => { o.out += s; } }, err: { write: (s) => { o.err += s; } } } }; };

test('help names the maker and says which commands use the network', async () => {
  const { o, io } = capture();
  assert.equal(await main(['--help'], io), 0);
  assert.match(o.out, /Made by Filelayer/); assert.match(o.out, /No telemetry: only prove\s+\(your app\) and storage \(your storage service\) use the network/);
});

test('explain gives why, when it is not a problem, and the fix; unknown ids exit 2', async () => {
  const { o, io } = capture();
  assert.equal(await main(['explain', 'fr-b01'], io), 0);
  assert.match(o.out, /Why it matters/); assert.match(o.out, /When it is not a problem/); assert.match(o.out, /Fix:/);
  assert.equal(await main(['explain', 'FR-X00'], io), 2);
});

test('prove without a config is a usage error and prints no report', async () => {
  const { o, io } = capture();
  await assert.rejects(main(['prove'], io), /one config file/);
  await assert.rejects(main(['prove', '/no/such/file.json'], io), /cannot read it as JSON/);
  assert.equal(o.out, '');
});
