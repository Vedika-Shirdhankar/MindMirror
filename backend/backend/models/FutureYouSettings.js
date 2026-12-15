// models/FutureYouSettings.js — one row per user: tone, goal, quiet hours and proof consent.

const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const futureYouSettingsSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    tone: { type: String, enum: ['gentle', 'direct', 'blunt'], default: 'gentle' },
    // The goal the card talks about. Set by the user — never inferred.
    goal: {
      label: { type: String, default: '', set: encrypt, get: decrypt },
      date: { type: String, default: '' }, // YYYY-MM-DD, optional
    },
    timezone: { type: String, default: 'Asia/Kolkata' },
    quietStart: { type: String, default: '23:00', match: HHMM },
    quietEnd: { type: String, default: '07:00', match: HHMM },
    useProof: { type: Boolean, default: true },
    showFutureSelf: { type: Boolean, default: true },
    // Memory index ids the user never wants shown as proof.
    hiddenProof: [{ type: mongoose.Schema.Types.ObjectId }],
    // "before|after" pairs of memory ids the user approved. Unapproved pairs are shown blurred.
    approvedPairs: [{ type: String }],
    notificationsSeenAt: { type: Date, default: null },
    // How often the user said a card wasn't what was happening — used to show fewer prompts.
    notHappeningCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { getters: true, transform: (_d, r) => { delete r.__v; delete r.id; return r; } },
    toObject: { getters: true },
  }
);

module.exports = mongoose.model('FutureYouSettings', futureYouSettingsSchema);
module.exports.HHMM = HHMM;
