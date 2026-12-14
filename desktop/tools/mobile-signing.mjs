import nacl from 'tweetnacl';

const prefix = '302e020100300506032b657004220420';
function decode64(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
export function readSigningKey(pem, publicPem) {
  const match = pem.trim().match(/^-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----$/);
  if (!match?.[1]) throw new Error('اختار ملف المفتاح الخاص الأصلي بصيغة PEM.');
  const der = decode64(match[1].replace(/\s/g, ''));
  const hex = Array.from(der.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  if (der.length !== 48 || hex !== prefix) throw new Error('صيغة المفتاح غير مدعومة؛ استخدم مفتاح مزايا الأصلي.');
  const key = nacl.sign.keyPair.fromSeed(der.slice(16));
  const publicDer = decode64(publicPem.replace(/-----[^-]+-----|\s/g, ''));
  if (publicDer.length !== 44 || !nacl.verify(key.publicKey, publicDer.slice(-32))) {
    key.secretKey.fill(0);
    throw new Error('هذا المفتاح لا يطابق نسخة منظومة مزايا.');
  }
  der.fill(0);
  return key.secretKey;
}
export function mobileLicense(rawDevice, secretKey) {
  const device = rawDevice.trim().toUpperCase();
  if (!/^MZY-(?:[A-F0-9]{6}-){3}[A-F0-9]{6}$/.test(device)) throw new Error('معرّف الجهاز غير صحيح؛ انسخه كاملاً من شاشة تفعيل الزبون.');
  if (!(secretKey instanceof Uint8Array) || secretKey.length !== 64) throw new Error('اختار المفتاح الخاص أولاً.');
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ version: 1, device })));
  const signature = nacl.sign.detached(new TextEncoder().encode(payload), secretKey);
  return `MZY1.${payload}.${base64url(signature)}`;
}