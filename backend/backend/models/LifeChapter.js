// models/LifeChapter.js — user-curated chapters that group memories (e.g. "College Journey").
const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const chapterMemorySchema = new mongoose.Schema(
  {
    sourceType: { type: String, enum: ['journal', 'dayframe', 'video', 'studio'], required: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    addedBy: { type: String, enum: ['user', 'suggestion'], default: 'user' },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const lifeChapterSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, set: encrypt, get: decrypt },
    description: { type: String, default: '', set: encrypt, get: decrypt },
    color: { type: String, default: '#7F77DD', match: /^#[0-9a-fA-F]{6}$/ },
    origin: { type: String, enum: ['manual', 'suggested'], default: 'manual' },
    memories: { type: [chapterMemorySchema], default: [] },
  },
  {
    timestamps: true,
    toJSON: { getters: true, transform: (_d, r) => { delete r.__v; delete r.id; return r; } },
    toObject: { getters: true },
  }
);

lifeChapterSchema.index({ user: 1, updatedAt: -1 });

module.exports = mongoose.model('LifeChapter', lifeChapterSchema);
