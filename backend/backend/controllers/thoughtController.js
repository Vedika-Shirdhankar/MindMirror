// controllers/thoughtController.js
// MindMirror — ThoughtMirror API Controller
// Implements DistilBERT classification + crisis gating + Gemini reflection modes
// + opt-in encrypted MongoDB persistence and Thought Evolution timeline.

const ThoughtEntry = require('../models/ThoughtEntry');
const User = require('../models/User');
const FutureSelfMessage = require('../models/FutureSelfMessage');
const { classifyJournal } = require('../services/mlService');
const { CRISIS_RESOURCES } = require('../utils/crisisResources');
const {
  detectThoughtSafetyRisk,
  analyzeThoughtWithAI,
  reframeThoughtPerspectives,
  reflectThoughtGuidance,
  guideRegretRelease,
} = require('../utils/thoughtMirrorAI');

const VALID_MODES = ['understand', 'reframe', 'release', 'pause'];

async function buildSafetySupportPayload(userId) {
  let futureSelf = null;
  try {
    futureSelf = await FutureSelfMessage.findOne({ user: userId }).lean();
  } catch {
    futureSelf = null;
  }

  return {
    ...CRISIS_RESOURCES,
    isSafetyMode: true,
    riskLevel: 'high',
    gentleNote:
      'You do not have to carry this alone right now. Instead of reframing this thought, please consider reaching out to someone safe or one of these confidential support lines.',
    groundingMessage: futureSelf
      ? {
          messageType: futureSelf.messageType,
          text: futureSelf.text,
          mediaUrl: futureSelf.mediaUrl,
          promptUsed: futureSelf.promptUsed,
          createdAt: futureSelf.createdAt,
        }
      : null,
  };
}

async function getUserContext(userId) {
  const user = await User.findById(userId).select('language supportPreferences').lean();
  return {
    language: user?.language || 'en',
    supportPreferences: user?.supportPreferences || {},
  };
}

// POST /api/thoughts/analyze
async function analyzeThought(req, res, next) {
  try {
    const { thought, mode = 'reframe', save = false } = req.body;
    if (typeof thought !== 'string' || !thought.trim()) {
      return res.status(400).json({ error: 'Please enter a thought to explore.' });
    }

    const cleanThought = thought.trim();
    const safeMode = VALID_MODES.includes(mode) ? mode : 'reframe';

    // Pause mode: no AI analysis requested — optionally save quiet note if requested
    if (safeMode === 'pause') {
      let savedEntry = null;
      if (save) {
        savedEntry = await ThoughtEntry.create({
          user: req.userId,
          mode: 'pause',
          originalThought: cleanThought,
        });
      }
      return res.json({
        mode: 'pause',
        isSafetyMode: false,
        savedEntry,
      });
    }

    // 1. Run DistilBERT classification first for language pattern + safety gate
    const mlResult = await classifyJournal(cleanThought);
    const safety = detectThoughtSafetyRisk(cleanThought, mlResult);

    if (safety.isSafetyMode) {
      const support = await buildSafetySupportPayload(req.userId);
      return res.json({
        mode: safeMode,
        isSafetyMode: true,
        support,
        mlAnalysis: {
          label: mlResult?.available ? mlResult.label : null,
          confidence: mlResult?.available ? mlResult.confidence : null,
          scores: mlResult?.available ? mlResult.scores || {} : {},
        },
      });
    }

    // 2. Run Gemini ThoughtMirror structured analysis
    const { language, supportPreferences } = await getUserContext(req.userId);
    const analysis = await analyzeThoughtWithAI(
      cleanThought,
      safeMode,
      mlResult,
      language,
      supportPreferences
    );

    const mlAnalysis = {
      label: mlResult?.available ? mlResult.label : null,
      confidence: mlResult?.available ? mlResult.confidence : null,
      scores: mlResult?.available ? mlResult.scores || {} : {},
    };

    let savedEntry = null;
    if (save) {
      savedEntry = await ThoughtEntry.create({
        user: req.userId,
        mode: safeMode,
        originalThought: cleanThought,
        perspectives: analysis.perspectives,
        thoughtDetective: analysis.thoughtDetective,
        factVsFear: analysis.factVsFear,
        futurePerspective: { oneYearPrompt: analysis.oneYearQuestion || '' },
        ml_analysis: mlAnalysis,
      });
    }

    res.json({
      mode: safeMode,
      isSafetyMode: false,
      analysis,
      mlAnalysis,
      savedEntry,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/thoughts/reframe
async function reframeThought(req, res, next) {
  try {
    const { thought, mode = 'reframe', focus = '' } = req.body;
    if (typeof thought !== 'string' || !thought.trim()) {
      return res.status(400).json({ error: 'Thought text is required.' });
    }

    const cleanThought = thought.trim();
    const mlResult = await classifyJournal(cleanThought);
    const safety = detectThoughtSafetyRisk(cleanThought, mlResult);

    if (safety.isSafetyMode) {
      const support = await buildSafetySupportPayload(req.userId);
      return res.json({ isSafetyMode: true, support });
    }

    const { language, supportPreferences } = await getUserContext(req.userId);
    const result = await reframeThoughtPerspectives(
      cleanThought,
      mode,
      focus,
      language,
      supportPreferences
    );

    res.json({
      isSafetyMode: false,
      perspectives: result.perspectives,
      source: result.source,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/thoughts/reflect
async function reflectThought(req, res, next) {
  try {
    const { thought, type = 'friend', userResponse = '' } = req.body;
    if (typeof thought !== 'string' || !thought.trim()) {
      return res.status(400).json({ error: 'Thought text is required.' });
    }

    const cleanThought = thought.trim();
    const safety = detectThoughtSafetyRisk(`${cleanThought} ${userResponse || ''}`);
    if (safety.isSafetyMode) {
      const support = await buildSafetySupportPayload(req.userId);
      return res.json({ isSafetyMode: true, support });
    }

    const { language, supportPreferences } = await getUserContext(req.userId);
    const reflection = await reflectThoughtGuidance(
      { thought: cleanThought, type, userResponse },
      language,
      supportPreferences
    );

    res.json({
      isSafetyMode: false,
      reflection,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/thoughts/release
async function releaseRegret(req, res, next) {
  try {
    const { whatHappened, holdingOnTo = '' } = req.body;
    if (typeof whatHappened !== 'string' || !whatHappened.trim()) {
      return res.status(400).json({ error: 'Please describe what happened first.' });
    }

    const combinedText = `${whatHappened.trim()} ${String(holdingOnTo || '').trim()}`;
    const mlResult = await classifyJournal(combinedText);
    const safety = detectThoughtSafetyRisk(combinedText, mlResult);

    if (safety.isSafetyMode) {
      const support = await buildSafetySupportPayload(req.userId);
      return res.json({ isSafetyMode: true, support });
    }

    const { language, supportPreferences } = await getUserContext(req.userId);
    const guidance = await guideRegretRelease(
      { whatHappened: whatHappened.trim(), holdingOnTo: String(holdingOnTo || '').trim() },
      language,
      supportPreferences
    );

    res.json({
      isSafetyMode: false,
      guidance,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/thoughts  (opt-in save)
async function saveThought(req, res, next) {
  try {
    const {
      mode = 'reframe',
      originalThought,
      perspectives,
      selectedPerspectiveKey = '',
      selectedPerspectiveText = '',
      thoughtDetective,
      factVsFear,
      friendPerspective,
      regretRelease,
      futurePerspective,
      ml_analysis,
      date,
    } = req.body;

    if (typeof originalThought !== 'string' || !originalThought.trim()) {
      return res.status(400).json({ error: 'Original thought text is required to save.' });
    }

    const entry = await ThoughtEntry.create({
      user: req.userId,
      mode: VALID_MODES.includes(mode) ? mode : 'reframe',
      originalThought: originalThought.trim(),
      perspectives: perspectives || {},
      selectedPerspectiveKey: selectedPerspectiveKey || '',
      selectedPerspectiveText: selectedPerspectiveText || '',
      thoughtDetective: thoughtDetective || {},
      factVsFear: factVsFear || {},
      friendPerspective: friendPerspective || {},
      regretRelease: regretRelease || {},
      futurePerspective: futurePerspective || {},
      ml_analysis: ml_analysis || {},
      date: date ? new Date(date) : new Date(),
    });

    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
}

// GET /api/thoughts/history
async function getThoughtHistory(req, res, next) {
  try {
    const filter = { user: req.userId };
    if (req.query.mode && VALID_MODES.includes(req.query.mode)) {
      filter.mode = req.query.mode;
    }

    const entries = await ThoughtEntry.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .limit(100);

    res.json({ entries });
  } catch (err) {
    next(err);
  }
}

// GET /api/thoughts/evolution
// Groups saved thoughts chronologically by month to highlight shifts in perspective.
async function getThoughtEvolution(req, res, next) {
  try {
    const entries = await ThoughtEntry.find({ user: req.userId })
      .sort({ date: -1, createdAt: -1 })
      .limit(120);

    const groupsMap = new Map();

    for (const entry of entries) {
      const dt = new Date(entry.date || entry.createdAt);
      const monthKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const monthLabel = dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

      if (!groupsMap.has(monthKey)) {
        groupsMap.set(monthKey, {
          monthKey,
          monthLabel,
          items: [],
        });
      }

      const reframedText =
        entry.selectedPerspectiveText ||
        entry.perspectives?.newPerspective ||
        entry.factVsFear?.balancedInterpretation ||
        '';

      const reflectionNote =
        entry.thoughtDetective?.userReflection ||
        entry.friendPerspective?.userAdviceToFriend ||
        entry.futurePerspective?.futureSelfLetter ||
        (entry.regretRelease?.readyToRelease ? 'Released with clarity' : '');

      groupsMap.get(monthKey).items.push({
        _id: entry._id,
        date: entry.date || entry.createdAt,
        mode: entry.mode,
        originalThought: entry.originalThought,
        reframedThought: reframedText,
        selectedPerspectiveKey: entry.selectedPerspectiveKey,
        reflectionNote,
        patterns: entry.thoughtDetective?.patterns || [],
        readyToRelease: Boolean(entry.regretRelease?.readyToRelease),
      });
    }

    res.json({
      timeline: Array.from(groupsMap.values()),
      totalCount: entries.length,
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/thoughts/:id
async function updateThought(req, res, next) {
  try {
    const entry = await ThoughtEntry.findOne({ _id: req.params.id, user: req.userId });
    if (!entry) {
      return res.status(404).json({ error: 'Thought reflection not found.' });
    }

    const {
      originalThought,
      selectedPerspectiveKey,
      selectedPerspectiveText,
      userReflection,
      futureSelfLetter,
      readyToRelease,
    } = req.body;

    if (typeof originalThought === 'string' && originalThought.trim()) {
      entry.originalThought = originalThought.trim();
    }
    if (typeof selectedPerspectiveKey === 'string') {
      entry.selectedPerspectiveKey = selectedPerspectiveKey;
    }
    if (typeof selectedPerspectiveText === 'string') {
      entry.selectedPerspectiveText = selectedPerspectiveText.trim();
    }
    if (typeof userReflection === 'string') {
      entry.thoughtDetective = {
        ...(entry.thoughtDetective?.toObject ? entry.thoughtDetective.toObject() : entry.thoughtDetective),
        userReflection: userReflection.trim(),
      };
    }
    if (typeof futureSelfLetter === 'string') {
      entry.futurePerspective = {
        ...(entry.futurePerspective?.toObject ? entry.futurePerspective.toObject() : entry.futurePerspective),
        futureSelfLetter: futureSelfLetter.trim(),
      };
    }
    if (typeof readyToRelease === 'boolean') {
      entry.regretRelease = {
        ...(entry.regretRelease?.toObject ? entry.regretRelease.toObject() : entry.regretRelease),
        readyToRelease,
      };
    }

    await entry.save();
    res.json({ entry });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/thoughts/:id
async function deleteThought(req, res, next) {
  try {
    const deleted = await ThoughtEntry.findOneAndDelete({
      _id: req.params.id,
      user: req.userId,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Thought reflection not found.' });
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  analyzeThought,
  reframeThought,
  reflectThought,
  releaseRegret,
  saveThought,
  getThoughtHistory,
  getThoughtEvolution,
  updateThought,
  deleteThought,
};
