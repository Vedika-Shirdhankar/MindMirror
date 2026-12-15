// models/JournalEntry.js
const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

// Sub-schema for a related/similar memory reference returned by AI analysis
const relatedMemorySchema = new mongoose.Schema(
  {
    entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
    reason: { type: String }, // why this past entry is similar
  },
  { _id: false }
);

const journalEntrySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Sensitive journal text is encrypted at rest using AES-256-GCM
    text: {
      type: String,
      required: true,
      set: encrypt,
      get: decrypt,
    },

    // ── manually logged (still supported, e.g. from the slider UI) ──
    mood: { type: Number, min: 1, max: 10 }, // legacy manual mood; AI mood_score below supersedes when present

    // ── AI-generated structured analysis (matches the spec format) ──
    themes: [{ type: String }],
    triggers: [{ type: String }],
    sentiment: { type: String, enum: ['positive', 'neutral', 'negative', 'mixed', ''], default: '' },
    mood_score: { type: Number, min: 1, max: 10 },
    summary: { type: String, default: '', set: encrypt, get: decrypt },
    coping_suggestions: [{ type: String }],
    trend: { type: String, enum: ['improving', 'worsening', 'stable', 'unknown', ''], default: '' },
    related_memories: [relatedMemorySchema],
    risk_level: { type: String, enum: ['none', 'low', 'moderate', 'high', ''], default: 'none' },
    needs_support: { type: Boolean, default: false },

    // ── Deeper emotional analysis (added in the AI-features pass) ──
    emotions: [{
      emotion: { type: String },
      intensity: { type: Number, min: 1, max: 5 },
      _id: false,
    }],
    stress_level: { type: Number, min: 1, max: 10 },
    anxiety_level: { type: Number, min: 1, max: 10 },
    burnout_signal: { type: Boolean, default: false },
    distortions: [{ type: String }],
    growth_suggestion: { type: String, default: '', set: encrypt, get: decrypt },
    affirmation: { type: String, default: '', set: encrypt, get: decrypt },

    // ── manually tagged coping strategies actually used (user input, distinct from AI suggestions) ──
    copingUsed: [{ type: String }],

    // ── DistilBERT ML classification signal (language pattern detection) ──
    ml_analysis: {
      label: { type: String, default: null },
      confidence: { type: Number, default: null },
      scores: { type: mongoose.Schema.Types.Mixed, default: {} },
    },

    // ── Action layer: one concrete next step per entry + rumination flag ──
    next_step: {
      text: { type: String, default: '', set: encrypt, get: decrypt },
      done: { type: Boolean, default: false },
      doneAt: { type: Date, default: null },
    },
    rumination: {
      flagged: { type: Boolean, default: false },
      similarCount: { type: Number, default: 0 },
    },

    resolved: { type: Boolean, default: false },
    resolvedNote: { type: String, default: '', set: encrypt, get: decrypt },
    pinned: { type: Boolean, default: false },

    // ── Semantic embedding (Gemini text-embedding-004, 768-dim) ──
    // Stored for in-process cosine similarity search.
    // select: false keeps it out of normal queries for performance.
    embedding: { type: [Number], select: false },

    date: { type: Date, default: Date.now },

    // ── Origin of the entry. 'dayframe' = mirrored from a verified handwritten DayFrame page ──
    source: { type: String, enum: ['journal', 'dayframe'], default: 'journal' },
    dayFrameEntry: { type: mongoose.Schema.Types.ObjectId, ref: 'DayFrameEntry', default: null },
  },
  {
    timestamps: true,
    toJSON: { getters: true },
    toObject: { getters: true },
  }
);

// Compound indexes for common access patterns
journalEntrySchema.index({ user: 1, date: -1 });           // list by user, newest first
journalEntrySchema.index({ user: 1, mood_score: 1 });      // analytics queries
journalEntrySchema.index({ user: 1, sentiment: 1, date: -1 }); // filter by sentiment
journalEntrySchema.index({ user: 1, resolved: 1 });        // filter unresolved entries
journalEntrySchema.index({ user: 1, pinned: 1, date: -1 }); // pinned entries
// Text index for full-text search fallback (supplements vector search)
journalEntrySchema.index({ text: 'text', summary: 'text' });

module.exports = mongoose.model('JournalEntry', journalEntrySchema);