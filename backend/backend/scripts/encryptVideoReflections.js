// scripts/encryptVideoReflections.js
// One-time: encrypts the note, transcript, summary and AI insight of video reflections that were
// saved before video encryption existed. Safe to run more than once: encrypted values are skipped.
//
// Run it where ENCRYPTION_KEY is the PRODUCTION key (for example in the Render shell), otherwise
// the live site cannot read the records it encrypts.
//
//   node scripts/encryptVideoReflections.js           # dry run: only counts, changes nothing
//   node scripts/encryptVideoReflections.js --apply   # encrypts
require('dotenv').config();
const mongoose = require('mongoose');
const { encrypt, isEncrypted } = require('../utils/encryption');
const { ENCRYPTED_VIDEO_FIELDS } = require('../utils/videoCrypto');

async function main() {
  const apply = process.argv.includes('--apply');
  if (!process.env.ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY is not set. Refusing to run.');
  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  const col = mongoose.connection.db.collection('videoreflections');

  let records = 0;
  let fields = 0;
  const cursor = col.find({}, { projection: Object.fromEntries(ENCRYPTED_VIDEO_FIELDS.map((f) => [f, 1])) });
  for await (const doc of cursor) {
    const $set = {};
    for (const f of ENCRYPTED_VIDEO_FIELDS) {
      const v = doc[f];
      if (typeof v === 'string' && v && !isEncrypted(v)) $set[f] = encrypt(v);
    }
    const n = Object.keys($set).length;
    if (!n) continue;
    records++;
    fields += n;
    if (apply) await col.updateOne({ _id: doc._id }, { $set });
  }
  console.log(`${apply ? 'Encrypted' : 'Would encrypt'} ${fields} field(s) in ${records} video record(s).`);
  if (!apply) console.log('Dry run only. Add --apply to encrypt.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
