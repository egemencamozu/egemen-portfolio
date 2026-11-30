import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sign, verify } from '../src/lib/hmac.js';
import { slugify, safeFilename } from '../src/lib/validate.js';

test('accepts a fresh, correct signature', () => {
  const ts = String(Date.now());
  assert.equal(verify('k', ts, '{"a":1}', sign('k', ts, '{"a":1}')), true);
});

test('rejects a tampered body, a wrong key and an old timestamp', () => {
  const ts = String(Date.now());
  const sig = sign('k', ts, '{"a":1}');
  assert.equal(verify('k', ts, '{"a":2}', sig), false);
  assert.equal(verify('other', ts, '{"a":1}', sig), false);
  const old = String(Date.now() - 10 * 60_000);
  assert.equal(verify('k', old, 'x', sign('k', old, 'x')), false);
  assert.equal(verify('k', null, 'x', sig), false);
});

test('slugify handles Turkish characters', () => {
  assert.equal(slugify('Çok Bulutlu Portföy Işığı'), 'cok-bulutlu-portfoy-isigi');
});

test('safeFilename strips path tricks', () => {
  assert.equal(safeFilename('../../etc/pass wd.png'), 'etc-pass-wd.png');
});
