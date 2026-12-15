// models/MemoryReflection.js — cached Reflection Studio narratives (AI) per period.
// The cache key includes a hash of the source memories so a reflection is regenerated
// only when the underlying entries change (prevents duplicate processing / Gemini cost).
const mongoose = require('mongoose');
const { encrypt, decrypt, isEncrypted } = require('../utils/encryption');

const encJson = (v) => (v == null ? v : typeof v === 'string' && isEncrypted(v) ? v : encrypt(JSON.stringify(v)));
const decJson = (v) => { if (!v) return null; try { return JSON.parse(decrypt(v)); } catch { return null; } };

const memoryReflectionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    period: { type: String, enum: ['day', 'week', 'month', 'year'], required: true },
    from: { type: String, required: true }, // YYYY-MM-DD
    to: { type: String, required: true },
    sourceHash: { type: String, required: true },
    content: { type: String, set: encJson, get: decJson }, // AI narrative with citations
    model: { type: String, default: '' },
  },
  { timestamps: true, toJSON: { getters: true }, toObject: { getters: true } }
);

memoryReflectionSchema.index({ user: 1, period: 1, from: 1 }, { unique: true });

module.exports = mongoose.model('MemoryReflection', memoryReflectionSchema);
