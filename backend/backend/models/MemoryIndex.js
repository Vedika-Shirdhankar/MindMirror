// models/MemoryIndex.js
// Unified memory index — ONE lightweight row per memory across every source
// (text journals incl. voice-dictated ones, verified DayFrame pages, video reflections,
// Journal Studio pages). It stores a REFERENCE to the original record plus retrieval
// metadata; the original content stays in its own collection and is read on demand,
// so journal records are never duplicated.

const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const SOURCE_TYPES = ['journal', 'dayframe', 'video', 'studio'];

const memoryIndexSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sourceType: { type: String, enum: SOURCE_TYPES, required: true },
    // Original record (_id in JournalEntry / VideoReflection / StudioEntry)
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Secondary reference used to open the original (e.g. the DayFrameEntry behind a mirrored journal entry)
    refId: { type: mongoose.Schema.Types.ObjectId, default: null },

    date: { type: Date, required: true },                       // when the memory happened (journal date)
    title: { type: String, default: '', set: encrypt, get: decrypt }, // short label for lists / graph
    categories: [{ type: String }],                              // source-provided themes / tags
    topics: [{ type: String }],                                  // normalised topic keys used for linking

    // Lightweight signals derived from the user's own words (regex, no AI):
    signals: {
      hasGoals: { type: Boolean, default: false },
      hasAchievement: { type: Boolean, default: false },
      activities: [{ type: String }],                           // DayFrame activities (normalised)
      selfMood: {                                               // only moods the USER set
        scale: { type: String, enum: ['slider10', 'rating5', 'label', ''], default: '' },
        value: { type: mongoose.Schema.Types.Mixed, default: null },
      },
    },

    verification: { type: String, enum: ['user-written', 'user-verified', 'ai-transcribed'], required: true },
    wordCount: { type: Number, default: 0 },

    embedding: { type: [Number], select: false },
    embeddingStatus: { type: String, enum: ['ready', 'missing', 'failed'], default: 'missing' },

    contentHash: { type: String, required: true },               // skip re-processing when unchanged
    sourceCreatedAt: { type: Date, default: null },
    syncedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    toJSON: { getters: true, transform: (_d, r) => { delete r.embedding; delete r.__v; delete r.id; return r; } },
    toObject: { getters: true },
  }
);

// One index row per source record — also the guard against duplicate processing.
memoryIndexSchema.index({ user: 1, sourceType: 1, sourceId: 1 }, { unique: true });
memoryIndexSchema.index({ user: 1, date: -1 });
memoryIndexSchema.index({ user: 1, topics: 1 });
memoryIndexSchema.index({ user: 1, sourceType: 1, date: -1 });

module.exports = mongoose.model('MemoryIndex', memoryIndexSchema);
module.exports.SOURCE_TYPES = SOURCE_TYPES;
