// shippedBy() (tools/lib/roadmap.mjs) decides when a coming-soon line names a version already on
// npm's next tag; tools/check-with-filelayer-cites.mjs then fails until the entry moves or goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shippedBy } from '../tools/lib/roadmap.mjs';
import { COMING_SOON } from '../src/rules/coming-soon.js';

test('a planned version is shipped when next is that version or later, in semver order', () => {
  const yes = [
    ['1.0.0-alpha.7', '1.0.0-alpha.7'], ['1.0.0-alpha.7', '1.0.0-alpha.8'], ['1.0.0-alpha.9', '1.0.0-alpha.10'],
    ['1.0.0-alpha.8', '1.0.0-beta.1'], ['1.0.0-alpha.8', '1.0.0-rc.1'], ['1.0.0-rc.1', '1.0.0'],
    ['1.0.0-alpha', '1.0.0-alpha.1'], ['1.0.0', '1.0.1'], ['0.9.9', '1.0.0-alpha.1'],
  ];
  const no = [
    ['1.0.0-alpha.7', '1.0.0-alpha.6'], ['1.0.0-alpha.10', '1.0.0-alpha.9'], ['1.0.0-beta.1', '1.0.0-alpha.8'],
    ['1.0.0', '1.0.0-rc.1'], ['1.0.0-alpha.1', '1.0.0-alpha'], ['1.0.1', '1.0.0'], ['1.0.0-alpha.1', '0.9.9'],
  ];
  for (const [p, n] of yes) assert.equal(shippedBy(p, n), true, `${p} by ${n}`);
  for (const [p, n] of no) assert.equal(shippedBy(p, n), false, `${p} by ${n}`);
});

test('no answer for something that is not a version', () => {
  assert.equal(shippedBy('soon', '1.0.0-alpha.6'), null);
  assert.equal(shippedBy('1.0.0-alpha.7', null), null);
});

test('today every coming-soon entry is after alpha.6, the next tag when 0.3.2 was published', () => {
  for (const [id, e] of Object.entries(COMING_SOON)) assert.equal(shippedBy(e.planned, '1.0.0-alpha.6'), false, id);
});
