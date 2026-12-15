// models/ThoughtEntry.js
// Stores opt-in ThoughtMirror reflections with AES-256-GCM field-level encryption at rest.

const mongoose = require('mongoose');
const { encrypt, decrypt } = require('../utils/encryption');

const factFearPairSchema = new mongoose.Schema(
  {
    fact: { type: String, default: '', set: encrypt, get: decrypt },
    fear: { type: String, default: '', set: encrypt, get: decrypt },
  },
  { _id: false }
);

const thoughtEntrySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    mode: {
      type: String,
      enum: ['understand', 'reframe', 'release', 'pause'],
      default: 'reframe',
    },

    originalThought: {
      type: String,
      required: true,
      set: encrypt,
      get: decrypt,
    },

    // 1. Thought Transformation Room
    perspectives: {
      understanding: { type: String, default: '', set: encrypt, get: decrypt },
      realityCheck: { type: String, default: '', set: encrypt, get: decrypt },
      compassion: { type: String, default: '', set: encrypt, get: decrypt },
      newPerspective: { type: String, default: '', set: encrypt, get: decrypt },
    },
    selectedPerspectiveKey: {
      type: String,
      enum: ['understanding', 'realityCheck', 'compassion', 'newPerspective', 'custom', ''],
      default: '',
    },
    selectedPerspectiveText: {
      type: String,
      default: '',
      set: encrypt,
      get: decrypt,
    },

    // 2. Thought Detective (possible patterns only — never a diagnosis)
    thoughtDetective: {
      patterns: [{ type: String }],
      reflectiveQuestion: { type: String, default: '', set: encrypt, get: decrypt },
      userReflection: { type: String, default: '', set: encrypt, get: decrypt },
      disclaimer: {
        type: String,
        default: 'These are possible thinking patterns to explore, not a medical or clinical diagnosis.',
      },
    },

    // 3. Fact vs Fear
    factVsFear: {
      pairs: [factFearPairSchema],
      balancedInterpretation: { type: String, default: '', set: encrypt, get: decrypt },
    },

    // 4. What Would You Tell Someone Else?
    friendPerspective: {
      prompt: { type: String, default: '', set: encrypt, get: decrypt },
      userAdviceToFriend: { type: String, default: '', set: encrypt, get: decrypt },
      contrastInsight: { type: String, default: '', set: encrypt, get: decrypt },
    },

    // 5. Regret Release
    regretRelease: {
      whatHappened: { type: String, default: '', set: encrypt, get: decrypt },
      holdingOnTo: { type: String, default: '', set: encrypt, get: decrypt },
      canChange: [{ type: String, set: encrypt, get: decrypt }],
      canLearn: [{ type: String, set: encrypt, get: decrypt }],
      outsideControl: [{ type: String, set: encrypt, get: decrypt }],
      releaseQuestion: { type: String, default: '', set: encrypt, get: decrypt },
      readyToRelease: { type: Boolean, default: false },
    },

    // 6. Future Perspective
    futurePerspective: {
      oneYearPrompt: { type: String, default: '', set: encrypt, get: decrypt },
      futureSelfLetter: { type: String, default: '', set: encrypt, get: decrypt },
    },

    // DistilBERT language signal
    ml_analysis: {
      label: { type: String, default: null },
      confidence: { type: Number, default: null },
      scores: { type: mongoose.Schema.Types.Mixed, default: {} },
    },

    date: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    toJSON: { getters: true },
    toObject: { getters: true },
  }
);

thoughtEntrySchema.index({ user: 1, date: -1 });
thoughtEntrySchema.index({ user: 1, mode: 1, date: -1 });

module.exports = mongoose.model('ThoughtEntry', thoughtEntrySchema);
