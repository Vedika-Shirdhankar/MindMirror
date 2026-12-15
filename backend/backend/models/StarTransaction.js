const mongoose = require('mongoose');

const starTransactionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['earn', 'spend', 'refund'], required: true },
  activity: { type: String, required: true },
  feature: { type: String, default: null },
  amount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['completed', 'reserved', 'refunded', 'failed'], default: 'completed' },
  idempotencyKey: { type: String, default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

starTransactionSchema.index({ user: 1, createdAt: -1 });
starTransactionSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
module.exports = mongoose.model('StarTransaction', starTransactionSchema);
