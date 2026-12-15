// models/ParkedThought.js — a thought the user chose to set aside until a time they picked.
// The text is the user's own words and is encrypted at rest. Nothing here is AI-generated.

const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const STATUSES = ['parked', 'returned', 'released'];
const RETURN_MODES = ['after_session', 'time', 'after_event'];

const parkedThoughtSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, required: true, set: encrypt, get: decrypt },
    status: { type: String, enum: STATUSES, default: 'parked' },
    returnMode: { type: String, enum: RETURN_MODES, required: true },
    // When it comes back. Null for after_session until that session ends.
    returnAt: { type: Date, default: null },
    eventLabel: { type: String, default: '', maxlength: 80 },
    focusSession: { type: mongoose.Schema.Types.ObjectId, ref: 'FocusSession', default: null },
    returnedAt: { type: Date, default: null },
    seenAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    origin: { type: String, enum: ['future_you', 'manual', 'session_setup'], default: 'manual' },
  },
  {
    timestamps: true,
    toJSON: { getters: true, transform: (_d, r) => { delete r.__v; delete r.id; return r; } },
    toObject: { getters: true },
  }
);

parkedThoughtSchema.index({ user: 1, status: 1, returnAt: 1 });
parkedThoughtSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('ParkedThought', parkedThoughtSchema);
module.exports.STATUSES = STATUSES;
module.exports.RETURN_MODES = RETURN_MODES;
