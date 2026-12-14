import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readSigningKey, mobileLicense } from '../tools/mobile-signing.mjs';
import { generateLicense } from '../tools/keygen.mjs';
import { verifyLicense } from '../license.mjs';
const device = 'MZY-ABCDEF-123456-ABCDEF-123456';
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
test('phone produces exactly the desktop seller license offline', () => {
  const key = readSigningKey(pem, publicPem);
  const code = mobileLicense(device, key);
  assert.equal(code, generateLicense(device, privateKey));
  assert.equal(verifyLicense(code, device, publicKey), true);
  key.fill(0);
});
test('phone license cannot activate a different customer device', () => {
  const key = readSigningKey(pem, publicPem);
  assert.equal(verifyLicense(mobileLicense(device, key), 'MZY-111111-123456-ABCDEF-123456', publicKey), false);
  key.fill(0);
});
test('phone rejects invalid device identifiers', () => {
  const key = readSigningKey(pem, publicPem);
  assert.throws(() => mobileLicense('111111', key), /معرّف الجهاز غير صحيح/);
  key.fill(0);
});
test('phone refuses a signing key from another system', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.throws(() => readSigningKey(pem, other.publicKey.export({ type: 'spki', format: 'pem' })), /لا يطابق/);
});
test('phone requires the original valid PEM key', () => {
  assert.throws(() => readSigningKey('not-a-key', publicPem), /المفتاح الخاص الأصلي/);
  assert.throws(() => mobileLicense(device, undefined), /المفتاح الخاص أولاً/);
});