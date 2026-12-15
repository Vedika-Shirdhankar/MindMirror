// models/FocusSession.js — a timed study block and the user's own check-in afterwards.

const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const focusSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    goalLabel: { type: String, default: '', set: encrypt, get: decrypt },
    plannedMinutes: { type: Number, required: true, min: 5, max: 120 },
    startedAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    // active → completed (timer ran out / user finished) or stopped (user ended early)
    status: { type: String, enum: ['active', 'completed', 'stopped'], default: 'active' },
    parkedThought: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkedThought', default: null },
    checkIn: {
      outcome: { type: String, enum: ['did_it', 'some', 'not_today', null], default: null },
      note: { type: String, default: '', set: encrypt, get: decrypt },
      keepAsWin: { type: Boolean, default: false }, // only wins the user marks are ever reused as proof
      at: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
    toJSON: { getters: true, transform: (_d, r) => { delete r.__v; delete r.id; return r; } },
    toObject: { getters: true },
  }
);

focusSessionSchema.index({ user: 1, status: 1, endsAt: 1 });
focusSessionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('FocusSession', focusSessionSchema);
