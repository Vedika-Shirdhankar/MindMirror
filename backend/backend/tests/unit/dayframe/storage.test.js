// tests/unit/dayframe/storage.test.js
const { encryptBuffer, decryptBuffer, isEncryptedBuffer } = require('../../../utils/fileEncryption');
const { sniffMimeType, validateFile } = require('../../../services/dayframeStorageService');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(20)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(32, 3)]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(40)]);

describe('DayFrame file validation (magic bytes)', () => {
  test.each([[PNG, 'image/png'], [JPG, 'image/jpeg'], [WEBP, 'image/webp'], [PDF, 'application/pdf'], [EXE, null]])(
    'sniffs %#', (buf, expected) => expect(sniffMimeType(buf)).toBe(expected)
  );

  test('accepts a real PNG', () => {
    expect(validateFile({ buffer: PNG, mimetype: 'image/png', originalname: 'page.png', size: PNG.length }))
      .toEqual({ ok: true, mimeType: 'image/png' });
  });

  test('accepts image/jpg alias', () => {
    expect(validateFile({ buffer: JPG, mimetype: 'image/jpg', originalname: 'scan.JPEG', size: JPG.length }).ok).toBe(true);
  });

  test('rejects an executable renamed to .png', () => {
    const r = validateFile({ buffer: EXE, mimetype: 'image/png', originalname: 'evil.png', size: EXE.length });
    expect(r.ok).toBe(false);
  });

  test('rejects mismatched declared type', () => {
    const r = validateFile({ buffer: PDF, mimetype: 'image/png', originalname: 'x.png', size: PDF.length });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/does not match/);
  });

  test('rejects unsupported extension', () => {
    expect(validateFile({ buffer: PNG, mimetype: 'image/png', originalname: 'x.gif', size: PNG.length }).ok).toBe(false);
  });

  test('rejects files over 10 MB', () => {
    expect(validateFile({ buffer: PNG, mimetype: 'image/png', originalname: 'x.png', size: 11 * 1024 * 1024 }).ok).toBe(false);
  });
});

describe('DayFrame image encryption at rest', () => {
  test('round-trips and does not leak plaintext', () => {
    const enc = encryptBuffer(PNG);
    expect(isEncryptedBuffer(enc)).toBe(true);
    expect(enc.includes(PNG.subarray(0, 8))).toBe(false);
    expect(decryptBuffer(enc).equals(PNG)).toBe(true);
  });

  test('uses a fresh IV each time', () => {
    expect(encryptBuffer(PNG).equals(encryptBuffer(PNG))).toBe(false);
  });

  test('tampering is detected', () => {
    const enc = encryptBuffer(PNG);
    enc[enc.length - 1] ^= 0xff;
    expect(() => decryptBuffer(enc)).toThrow(/Unable to decrypt/);
  });
});
