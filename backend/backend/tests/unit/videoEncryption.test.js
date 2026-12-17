// tests/unit/videoEncryption.test.js — video note, transcript, summary and AI insight are stored
// encrypted (like journal text), read back decrypted, and old plain-text records still read fine.
// No database: documents are built in memory and update casting is checked directly.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test-encryption-key-for-video-tests';
const VideoReflection = require('../../models/VideoReflection');
const { isEncrypted, encrypt } = require('../../utils/encryption');
const { decryptVideoFields, ENCRYPTED_VIDEO_FIELDS } = require('../../utils/videoCrypto');

const sample = {
  user: '64b000000000000000000001', title: 'Late night', videoUrl: '/uploads/v.webm',
  note: 'my note', transcript: 'I felt lonely tonight.', summary: 'A hard night.', aiGeneratedInsights: 'You reached out.',
};

describe('VideoReflection encryption', () => {
  it('stores the personal text encrypted and reads it back as plain text', () => {
    const doc = new VideoReflection(sample);
    for (const f of ENCRYPTED_VIDEO_FIELDS) {
      expect(isEncrypted(doc.get(f, null, { getters: false }))).toBe(true);
      expect(doc[f]).toBe(sample[f]);
    }
    expect(doc.title).toBe('Late night'); // title stays plain
    const json = doc.toJSON();
    expect(json.transcript).toBe('I felt lonely tonight.');
  });

  it('encrypts text written by updateOne (the video worker saves results this way)', () => {
    const q = VideoReflection.updateOne({ _id: '64b000000000000000000002' }, { transcript: 'hello', summary: 's', processingStatus: 'completed' });
    const cast = q._castUpdate(q._update);
    expect(isEncrypted(cast.$set.transcript)).toBe(true);
    expect(isEncrypted(cast.$set.summary)).toBe(true);
    expect(cast.$set.processingStatus).toBe('completed');
  });

  it('decryptVideoFields turns lean results back into plain text, and leaves old plain text alone', () => {
    const lean = { _id: 'x', title: 't', note: encrypt('n'), transcript: encrypt('words'), summary: 'old plain summary' };
    const out = decryptVideoFields(lean);
    expect(out).toMatchObject({ note: 'n', transcript: 'words', summary: 'old plain summary', title: 't' });
    expect(lean.transcript).not.toBe('words'); // input not mutated
    expect(decryptVideoFields(null)).toBeNull();
  });

  it('does not encrypt twice', () => {
    const doc = new VideoReflection({ ...sample, transcript: encrypt('once') });
    expect(doc.transcript).toBe('once');
  });
});
