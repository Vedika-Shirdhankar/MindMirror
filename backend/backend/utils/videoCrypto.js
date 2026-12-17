// utils/videoCrypto.js
// VideoReflection keeps its personal text (note, transcript, summary, AI insight) encrypted at
// rest, like journal entries. Mongoose getters decrypt it on documents, but `.lean()` and
// aggregate() results skip getters, so any code that reads videos with `.lean()` must pass
// them through decryptVideoFields() before using or returning the text.
const { decrypt } = require('./encryption');

const ENCRYPTED_VIDEO_FIELDS = ['note', 'transcript', 'summary', 'aiGeneratedInsights'];

function decryptVideoFields(video) {
  if (!video || typeof video !== 'object') return video;
  const out = { ...video };
  for (const field of ENCRYPTED_VIDEO_FIELDS) {
    if (typeof out[field] === 'string') out[field] = decrypt(out[field]);
  }
  return out;
}

module.exports = { ENCRYPTED_VIDEO_FIELDS, decryptVideoFields };
