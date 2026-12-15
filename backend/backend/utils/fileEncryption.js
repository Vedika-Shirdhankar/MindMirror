// utils/fileEncryption.js
// AES-256-GCM encryption for binary payloads (DayFrame handwritten page images).
// Uses the same key material as utils/encryption.js so there is one key to manage.
//
// Layout of an encrypted buffer:
//   [ 4 bytes magic "MMF1" ][ 12 bytes IV ][ 16 bytes auth tag ][ ciphertext ]

const crypto = require('crypto');
const { getEncryptionKey, getCandidateKeys } = require('./encryption');

const MAGIC = Buffer.from('MMF1');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function isEncryptedBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length > MAGIC.length + IV_LENGTH + TAG_LENGTH && buf.subarray(0, 4).equals(MAGIC);
}

function encryptBuffer(plain) {
  if (!Buffer.isBuffer(plain)) throw new TypeError('encryptBuffer expects a Buffer');
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, ciphertext]);
}

function decryptBuffer(buf) {
  if (!isEncryptedBuffer(buf)) return buf; // stored unencrypted (should not happen, but stay readable)
  const iv = buf.subarray(4, 4 + IV_LENGTH);
  const tag = buf.subarray(4 + IV_LENGTH, 4 + IV_LENGTH + TAG_LENGTH);
  const ciphertext = buf.subarray(4 + IV_LENGTH + TAG_LENGTH);

  let lastErr;
  for (const key of getCandidateKeys()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Unable to decrypt file: ${lastErr ? lastErr.message : 'unknown error'}`);
}

module.exports = { encryptBuffer, decryptBuffer, isEncryptedBuffer };
