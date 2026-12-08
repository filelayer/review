import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClient } from '../src/net/client.js';

const seen = [];
const fakeFetch = async (u, init) => { seen.push([String(u), init.method, init.redirect]); return { status: 200 }; };

test('the client reaches only the app under test, with the allowed methods, never following redirects', async () => {
  const req = makeClient({ allowedOrigins: ['http://localhost:3000'], fetchImpl: fakeFetch });
  await req('http://localhost:3000/api/files/1');
  assert.deepEqual(seen.at(-1), ['http://localhost:3000/api/files/1', 'GET', 'manual']);
  await assert.rejects(req('https://example.com/collect'), /not the app under test/);
  await assert.rejects(req('http://localhost:3001/x'), /not the app under test/);
  await assert.rejects(req('http://localhost:3000/api/files/1', { method: 'DELETE' }), /not allowed/);
  assert.equal(seen.length, 1);
});
