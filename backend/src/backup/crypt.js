// PEER-53: backups are encrypted before they leave the machine that makes them. Each backup gets
// a fresh AES-256-GCM key, and that key is locked with the owner's RSA public key
// (backup-public-key.pem, safe to publish). Only the private key, which never goes into the repo
// or GitHub, opens a backup. The file is: MAGIC, one JSON header line, then the ciphertext.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const MAGIC = 'PLBK1\n';

export function encryptBackup(plain, publicKeyPem) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(zlib.gzipSync(Buffer.from(plain))), cipher.final()]);
  const header = {
    v: 1,
    key: crypto.publicEncrypt({ key: publicKeyPem, oaepHash: 'sha256', padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, key).toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
  return Buffer.concat([Buffer.from(MAGIC), Buffer.from(`${JSON.stringify(header)}\n`), body]);
}

export function decryptBackup(file, privateKeyPem) {
  const buf = Buffer.from(file);
  if (buf.subarray(0, MAGIC.length).toString() !== MAGIC) throw new Error('Not a Peerlytics backup file.');
  const end = buf.indexOf(0x0a, MAGIC.length);
  if (end < 0) throw new Error('The backup header is damaged.');
  const header = JSON.parse(buf.subarray(MAGIC.length, end).toString());
  if (header.v !== 1) throw new Error(`Unknown backup version ${header.v}.`);
  const key = crypto.privateDecrypt({ key: privateKeyPem, oaepHash: 'sha256', padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, Buffer.from(header.key, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(header.tag, 'base64'));
  // GCM checks the tag in final(), so a changed file fails here instead of giving wrong data.
  const zipped = Buffer.concat([decipher.update(buf.subarray(end + 1)), decipher.final()]);
  return zlib.gunzipSync(zipped).toString();
}
