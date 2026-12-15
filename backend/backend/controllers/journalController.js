// controllers/journalController.js
const JournalEntry = require('../models/JournalEntry');
const User = require('../models/User');
const { analyzeJournalEntry } = require('../utils/aiAnalysis');
const { CRISIS_RESOURCES } = require('../utils/crisisResources');
const { generateEmbedding, cosineSimilarity } = require('../utils/embeddings');
const { extractAndSaveActions } = require('../utils/actionExtractor');
const { classifyJournal } = require('../services/mlService');
const { cache } = require('../utils/cache');
const { decrypt } = require('../utils/encryption');

// GET /api/journal
async function getEntries(req, res, next) {
  try {
    const entries = await JournalEntry.find({ user: req.userId })
      .sort({ date: -1 })
      .populate('related_memories.entryId', 'text date themes mood_score');
    res.json({ entries });
  } catch (err) {
    next(err);
  }
}

// POST /api/journal
// Reliability First: Saves the user's reflection to MongoDB FIRST before executing AI/ML analysis.
// If AI fails, the journal is guaranteed to remain saved and safely returned.
async function createEntry(req, res, next) {
  let entry;
  try {
    const { text, mood, copingUsed, date } = req.body;
    if (typeof text !== "string") {
      return res.status(400).json({ error: "Text must be a string." });
    }
    if (!text?.trim()) {
      return res.status(400).json({ error: 'Entry text is required.' });
    }

    const trimmedText = text.trim();
    const rawMood = mood ?? 5;
    const safeMood = Math.min(10, Math.max(1, Number.isFinite(+rawMood) ? +rawMood : 5));

    // Date validation: Allow past and current date, disallow future dates
    let entryDate = new Date();
    if (date) {
      const parsedDate = new Date(date);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ error: 'Invalid date format provided.' });
      }
      // 12-hour buffer to account for timezone skew / end-of-day offsets
      const maxAllowedTime = Date.now() + 12 * 60 * 60 * 1000;
      if (parsedDate.getTime() > maxAllowedTime) {
        return res.status(400).json({ error: 'Journal entries cannot be created for a future date.' });
      }
      entryDate = parsedDate;
    }

    // ── 1. MANDATORY PERSISTENCE: Save journal entry immediately ──
    entry = await JournalEntry.create({
      user: req.userId,
      text: trimmedText,
      mood: safeMood,
      copingUsed: copingUsed || [],
      sentiment: 'neutral',
      risk_level: 'none',
      date: entryDate,
    });

    // Invalidate cached monthly reflections for this user
    cache.invalidatePrefix(`reflection:${req.userId}`);

    const { getApiKeys } = require('../utils/geminiHelper');
    const hasApiKeys = getApiKeys().length > 0;

    // Pull user configuration & support preferences for personalized grounding
    const user = await User.findById(req.userId).select('language supportPreferences').lean();

    // Pull recent history for trend comparison + similar-memory matching
    const previousEntries = await JournalEntry.find({ user: req.userId, _id: { $ne: entry._id } })
      .sort({ date: -1 })
      .limit(15)
      .then((docs) => docs.map((d) => d.toObject({ getters: true }))); // decrypted (lean() would pass ciphertext to Gemini)

    // ── 2. PARALLEL AI / ML PROCESSING ──
    // 2a. DistilBERT text pattern signal (FastAPI microservice)
    const mlPromise = classifyJournal(trimmedText);

    // 2b. Gemini contextual analysis with user's support preferences
    let analysis = {
      themes: [], triggers: [], sentiment: 'neutral', mood_score: safeMood,
      summary: '', coping_suggestions: [], trend: 'unknown',
      related_memories: [], risk_level: 'none', needs_support: false,
      emotions: [], stress_level: 5, anxiety_level: 5, burnout_signal: false,
      distortions: [], growth_suggestion: '', affirmation: '',
    };

    let aiError = null;
    const geminiPromise = (async () => {
      if (hasApiKeys) {
        try {
          return await analyzeJournalEntry(
            trimmedText,
            previousEntries,
            null, // legacy param — executeWithFallback handles keys internally
            user?.language || 'en',
            user?.supportPreferences || {}
          );
        } catch (e) {
          aiError = e.message;
          return null;
        }
      } else {
        aiError = 'No Gemini API key configured on server.';
        return null;
      }
    })();

    const [mlResult, geminiResult] = await Promise.all([mlPromise, geminiPromise]);
    if (geminiResult) {
      analysis = geminiResult;
    }

    const mlAnalysisData = mlResult?.available
      ? {
          label: mlResult.label,
          confidence: mlResult.confidence,
          scores: mlResult.scores || {},
        }
      : null;

    // AI mood_score supersedes when available
    const finalMood = Number.isFinite(+analysis.mood_score)
      ? Math.min(10, Math.max(1, +analysis.mood_score))
      : safeMood;

    // ── 3. UPDATE SAVED JOURNAL WITH AI INSIGHTS ──
    entry.mood_score = finalMood;
    entry.themes = analysis.themes || [];
    entry.triggers = analysis.triggers || [];
    entry.sentiment = analysis.sentiment || 'neutral';
    entry.summary = analysis.summary || '';
    entry.coping_suggestions = analysis.coping_suggestions || [];
    entry.trend = analysis.trend || 'unknown';
    entry.related_memories = analysis.related_memories || [];
    entry.risk_level = analysis.risk_level || 'none';
    entry.needs_support = Boolean(analysis.needs_support);
    entry.emotions = analysis.emotions || [];
    entry.stress_level = analysis.stress_level || 5;
    entry.anxiety_level = analysis.anxiety_level || 5;
    entry.burnout_signal = Boolean(analysis.burnout_signal);
    entry.distortions = analysis.distortions || [];
    entry.growth_suggestion = analysis.growth_suggestion || '';
    entry.affirmation = analysis.affirmation || '';
    entry.ml_analysis = mlAnalysisData;

    await entry.save();

    // ── 4. VECTOR EMBEDDING & PAST-SELF VIDEO RECOMMENDATIONS ──
    let recommendedVideos = [];
    try {
      const vec = await generateEmbedding(trimmedText);
      await JournalEntry.updateOne({ _id: entry._id }, { embedding: vec });

      const VideoReflection = require('../models/VideoReflection');
      const { findSimilarVideos } = require('../utils/vectorSearch');
      const videoResults = await findSimilarVideos(VideoReflection, {
        embedding: vec,
        userId: req.userId,
        limit: 3,
      });
      recommendedVideos = videoResults.map(r => r.video);
    } catch (e) {
      console.warn('[embeddings/recommendations] Failed:', e.message);
    }

    // Fire-and-forget: extract actions from the journal text
    extractAndSaveActions(trimmedText, 'JournalEntry', entry._id, req.userId);

    const responseBody = {
      entry,
      recommendedVideos,
      aiError,
      mlAnalysis: mlAnalysisData,
      mlAvailable: Boolean(mlResult?.available),
    };

    // ── 5. DEDICATED HIGH-RISK SAFETY MODE & GROUNDING RESOURCE ──
    const isCrisisSignal =
      analysis.risk_level === 'moderate' ||
      analysis.risk_level === 'high' ||
      (mlResult?.label === 'suicidal' && (mlResult?.confidence || 0) >= 0.5);

    if (isCrisisSignal) {
      const FutureSelfMessage = require('../models/FutureSelfMessage');
      const futureSelfDoc = await FutureSelfMessage.findOne({ user: req.userId });
      const futureSelf = futureSelfDoc ? futureSelfDoc.toObject({ getters: true }) : null;

      responseBody.support = {
        ...CRISIS_RESOURCES,
        isSafetyMode: true,
        riskLevel: analysis.risk_level || (mlResult?.label === 'suicidal' ? 'high' : 'moderate'),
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

    res.status(201).json(responseBody);
  } catch (err) {
    // If journal entry was created before a downstream error, return the saved entry
    if (entry && entry._id) {
      return res.status(201).json({
        entry,
        aiError: 'AI analysis could not be completed at this moment, but your journal is safely saved.',
        mlAvailable: false,
      });
    }
    next(err);
  }
}

// DELETE /api/journal/:id
async function deleteEntry(req, res, next) {
  try {
    const entry = await JournalEntry.findOneAndDelete({ _id: req.params.id, user: req.userId });
    if (!entry) return res.status(404).json({ error: 'Entry not found.' });
    cache.invalidatePrefix(`reflection:${req.userId}`);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/journal/:id/resolve
async function markResolved(req, res, next) {
  try {
    const { resolvedNote } = req.body;
    const entry = await JournalEntry.findOneAndUpdate(
      { _id: req.params.id, user: req.userId },
      { resolved: true, resolvedNote: resolvedNote || '' },
      { new: true }
    );
    if (!entry) return res.status(404).json({ error: 'Entry not found.' });

    // Fire-and-forget: extract resolution strategies as action memories
    if (resolvedNote?.trim()) {
      extractAndSaveActions(resolvedNote.trim(), 'ResolutionNote', entry._id, req.userId);
    }

    res.json({ entry });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/journal/:id/next-step  (toggles done / not done)
async function toggleNextStep(req, res, next) {
  try {
    const entry = await JournalEntry.findOne({ _id: req.params.id, user: req.userId });
    if (!entry || !entry.next_step?.text) return res.status(404).json({ error: 'Next step not found.' });
    entry.next_step.done = !entry.next_step.done;
    entry.next_step.doneAt = entry.next_step.done ? new Date() : null;
    await entry.save();
    res.json({ entry });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/journal/:id/pin
async function togglePin(req, res, next) {
  try {
    const entry = await JournalEntry.findOne({ _id: req.params.id, user: req.userId });
    if (!entry) return res.status(404).json({ error: 'Entry not found.' });
    entry.pinned = !entry.pinned;
    await entry.save();
    res.json({ entry });
  } catch (err) {
    next(err);
  }
}

async function buildThoughtLadder(req, res, next) {
  try {
    const { situation } = req.body;
    if (!situation?.trim()) return res.status(400).json({ error: 'A situation description is required.' });

    const { executeWithFallback } = require('../utils/geminiHelper');

    const prompt = `You help people challenge cognitive distortions by breaking down catastrophic thinking into a "Thought Ladder."

Given this situation: "${situation.trim()}"

Return ONLY a JSON object (no markdown code blocks, no preamble, no commentary) with this structure:
{
  "fact": "the objective observable fact (1 sentence)",
  "predictions": [
    {"text": "first prediction/assumption", "type": "assumption"},
    {"text": "second prediction", "type": "prediction"},
    {"text": "third prediction", "type": "prediction"}
  ],
  "catastrophe": "the worst-case conclusion the person jumped to",
  "reframe": "a gentle, realistic alternative perspective (1-2 sentences)",
  "question": "one reflective question to help them examine the ladder"
}`;

    const rawText = await executeWithFallback(async (genAI) => {
      const model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' });
      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      });
      return result.response.text();
    });

    let ladder;
    try {
      ladder = JSON.parse(rawText.replace(/```json|```/g, '').trim());
    } catch {
      console.error('Failed to parse thought ladder output:', rawText);
      return res.status(502).json({ error: 'AI returned an unexpected format. Please try again.' });
    }

    res.json({ ladder });
  } catch (err) {
    next(err);
  }
}

// POST /api/journal/search
// Resilient Hybrid Search: Combines Gemini semantic vector retrieval with keyword,
// theme, and text matching with AES-256-GCM field-level decryption.
async function semanticSearch(req, res, next) {
  try {
    const { query } = req.body;
    if (!query?.trim()) return res.status(400).json({ error: 'Search query is required.' });

    const cleanQuery = query.trim();
    const queryLower = cleanQuery.toLowerCase();
    const terms = queryLower.split(/\s+/).filter(t => t.length > 1);

    // 1. Attempt query embedding (non-blocking fallback if rate-limited or offline)
    let queryVec = null;
    try {
      queryVec = await generateEmbedding(cleanQuery);
    } catch (e) {
      // Embedding service offline or key missing — degrade to text matching gracefully
    }

    // 2. Fetch all entries for this user
    const entries = await JournalEntry.find({ user: req.userId })
      .select('+embedding text date themes mood_score mood summary sentiment resolved resolvedNote source dayFrameEntry')
      .sort({ date: -1 })
      .lean();

    if (!entries.length) {
      return res.json({ results: [], total: 0 });
    }

    // 3. Score entries with hybrid weighting and decrypted plaintext
    const scored = entries.map(e => {
      // Decrypt field-level encrypted sensitive content
      const plainText = decrypt(e.text) || '';
      const plainSummary = decrypt(e.summary) || '';
      const plainResolvedNote = decrypt(e.resolvedNote) || '';

      let semanticScore = 0;
      if (queryVec && Array.isArray(e.embedding) && e.embedding.length) {
        try {
          semanticScore = Math.max(0, cosineSimilarity(queryVec, e.embedding));
        } catch {
          semanticScore = 0;
        }
      }

      // Keyword & phrase relevance
      let keywordScore = 0;
      const textLower = plainText.toLowerCase();
      const summaryLower = plainSummary.toLowerCase();
      const themesLower = (e.themes || []).map(t => String(t).toLowerCase());

      // Exact full query substring match gets high weight
      if (textLower.includes(queryLower)) {
        keywordScore += 0.60;
      } else if (summaryLower.includes(queryLower)) {
        keywordScore += 0.45;
      }

      // Individual term overlap
      let termMatches = 0;
      for (const t of terms) {
        if (textLower.includes(t)) termMatches++;
        if (summaryLower.includes(t)) termMatches += 0.5;
        if (themesLower.some(th => th.includes(t))) termMatches += 0.8;
      }
      if (terms.length > 0) {
        keywordScore += (termMatches / terms.length) * 0.40;
      }

      // Hybrid composite: if vector available, blend 55% semantic + 45% keyword
      const compositeScore = queryVec
        ? (semanticScore * 0.55 + Math.min(1, keywordScore) * 0.45)
        : Math.min(1, keywordScore);

      return {
        _id: e._id,
        text: plainText,
        date: e.date,
        themes: e.themes || [],
        mood_score: e.mood_score ?? e.mood,
        summary: plainSummary,
        sentiment: e.sentiment,
        resolved: e.resolved,
        resolvedNote: plainResolvedNote,
        source: e.source || 'journal',
        dayFrameEntry: e.dayFrameEntry || null,
        score: Math.round(compositeScore * 1000) / 1000,
        semanticScore: Math.round(semanticScore * 1000) / 1000,
        keywordScore: Math.round(keywordScore * 1000) / 1000,
      };
    });

    // 4. Filter relevant results (composite score > 0.20 or at least one keyword match)
    let filtered = scored
      .filter(e => e.score >= 0.20 || e.keywordScore > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 15);

    // If still empty but terms exist, fallback to substring search
    if (!filtered.length && terms.length) {
      filtered = scored
        .filter(e => {
          const tLower = (e.text || '').toLowerCase();
          return terms.some(term => tLower.includes(term));
        })
        .slice(0, 10);
    }

    res.json({ results: filtered, total: filtered.length });
  } catch (err) {
    next(err);
  }
}

module.exports = { getEntries, createEntry, deleteEntry, markResolved, toggleNextStep, togglePin, buildThoughtLadder, semanticSearch };