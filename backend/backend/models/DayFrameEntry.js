// models/DayFrameEntry.js
// DayFrame — handwritten daily journal entries (tablet stylus or photographed paper).
//
// Privacy model
//  • Original page images live in a private MongoDB GridFS bucket, AES-256-GCM encrypted,
//    and are only served through an authenticated, owner-checked API route.
//  • All text (OCR output, user-verified content, AI interpretations) is encrypted at rest
//    with the same field-level encryption JournalEntry uses.
//  • The user's own words (structuredContent / extractedText) are stored separately from
//    AI-generated interpretations (aiAnalysis, mlPrediction).

const mongoose = require('mongoose');
const { encrypt, decrypt, isEncrypted } = require('../utils/encryption');

// Encrypted JSON helpers: values are JSON-serialised then encrypted; getters decrypt + parse.
function encJson(v) {
  if (v === undefined || v === null) return v;
  if (typeof v === 'string' && isEncrypted(v)) return v;
  return encrypt(JSON.stringify(v));
}
function decJson(v) {
  if (v === undefined || v === null || v === '') return null;
  try {
    return JSON.parse(decrypt(v));
  } catch {
    return null;
  }
}

const pageSchema = new mongoose.Schema(
  {
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true }, // GridFS file id
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    order: { type: Number, required: true },
  },
  { _id: false }
);

const dayFrameEntrySchema = new mongoose.Schema(
  {
    // `user` matches every other MindMirror model; exposed as `userId` too.
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true, alias: 'userId' },

    inputMethod: { type: String, enum: ['tablet', 'paper'], required: true },

    // Lifecycle: uploaded → (extracting) → extracted | extraction_failed → verified
    status: {
      type: String,
      enum: ['uploaded', 'extracting', 'extracted', 'extraction_failed', 'verified'],
      default: 'uploaded',
      index: true,
    },

    pages: { type: [pageSchema], default: [] },

    // Authenticated API path of the first page (never a public URL).
    originalImageUrl: { type: String, default: '' },

    // Calendar day of the journal, stored at 12:00 UTC so the day is stable across timezones.
    journalDate: { type: Date, required: true, index: true },
    journalDateSource: { type: String, enum: ['upload', 'detected', 'user'], default: 'upload' },

    // ── The user's words ──────────────────────────────────────────────────────
    // Raw transcription returned by handwriting recognition (kept for provenance).
    extractedText: { type: String, default: '', set: encrypt, get: decrypt },
    // Structured content as first extracted (never modified afterwards).
    originalExtraction: { type: String, default: null, set: encJson, get: decJson },
    // Current structured content — after user verification this is the source of truth.
    structuredContent: { type: String, default: null, set: encJson, get: decJson },
    // Flattened plain text of the verified content (what the AI pipeline sees).
    verifiedText: { type: String, default: '', set: encrypt, get: decrypt },

    // ── Extraction metadata ──────────────────────────────────────────────────
    extractionConfidence: { type: mongoose.Schema.Types.Mixed, default: {} },
    uncertainSegments: { type: String, default: null, set: encJson, get: decJson },
    extractionMeta: { type: mongoose.Schema.Types.Mixed, default: {} },
    extractionMethod: { type: String, enum: ['ai', 'manual', ''], default: '' },
    extractionModel: { type: String, default: '' },
    extractedAt: { type: Date, default: null },
    extractionError: { type: String, default: '' },

    // ── Verification ─────────────────────────────────────────────────────────
    userVerified: { type: Boolean, default: false, index: true },
    verifiedAt: { type: Date, default: null },

    // ── AI interpretations (kept separate from the user's words) ─────────────
    aiAnalysis: { type: String, default: null, set: encJson, get: decJson },
    aiAnalysisStatus: {
      type: String,
      enum: ['none', 'pending', 'complete', 'partial', 'failed', 'skipped_no_consent'],
      default: 'none',
    },
    aiAnalysisError: { type: String, default: '' },
    aiAnalyzedAt: { type: Date, default: null },
    categories: [{ type: String }], // AI-derived themes, unencrypted for filtering
    mlPrediction: {
      label: { type: String, default: null },
      confidence: { type: Number, default: null },
      scores: { type: mongoose.Schema.Types.Mixed, default: {} },
    },

    // Link into the existing journaling system (calendar, timeline, search, analytics).
    linkedJournalEntry: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry', default: null },

    // Semantic embedding of verifiedText (same model/dimensions as JournalEntry).
    embedding: { type: [Number], select: false },
  },
  {
    timestamps: true,
    toJSON: {
      getters: true,
      virtuals: true,
      transform: (_doc, ret) => {
        delete ret.embedding;
        delete ret.__v;
        delete ret.id;
        return ret;
      },
    },
    toObject: { getters: true, virtuals: true },
  }
);

dayFrameEntrySchema.index({ user: 1, journalDate: -1 });
dayFrameEntrySchema.index({ user: 1, userVerified: 1, journalDate: -1 });

module.exports = mongoose.model('DayFrameEntry', dayFrameEntrySchema);
