// services/dayframeAnalysisService.js
// Connects VERIFIED DayFrame entries to MindMirror's existing intelligence layer.
// Nothing here is a new model integration — it reuses:
//   • services/mlService.classifyJournal           (DistilBERT)
//   • utils/aiAnalysis.analyzeJournalEntry         (Gemini contextual analysis)
//   • utils/embeddings.generateEmbedding           (semantic search vectors)
//   • utils/geminiHelper.executeWithFallback       (shared Gemini client + key rotation)
//   • utils/actionExtractor.extractAndSaveActions  (action memory)
// and mirrors each verified entry into a linked JournalEntry (source: 'dayframe') so it
// shows up in the Journal, Timeline (Memory Map), Smart Calendar, mood analytics,
// semantic search, Companion memory and Life Report without any of those being rebuilt.

const JournalEntry = require('../models/JournalEntry');
const DayFrameEntry = require('../models/DayFrameEntry');
const { classifyJournal } = require('./mlService');
const { analyzeJournalEntry } = require('../utils/aiAnalysis');
const { generateEmbedding } = require('../utils/embeddings');
const { executeWithFallback, getApiKeys } = require('../utils/geminiHelper');
const { extractAndSaveActions } = require('../utils/actionExtractor');
const { CRISIS_RESOURCES } = require('../utils/crisisResources');
const { cache } = require('../utils/cache');
const config = require('../config');
const logger = require('../utils/logger');
const {
  SECTIONS, CHECKIN_PERIODS, structuredToJournalText, sectionHasContent, journalDateToIso,
} = require('../utils/dayframeTemplate');

const ANALYSIS_MODEL = process.env.GEMINI_MODEL || config.gemini.model || 'gemini-2.5-flash';
const ANALYSIS_FALLBACK_MODELS = [...new Set([ANALYSIS_MODEL, 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean))];
const ANALYSIS_TIMEOUT_MS = 30000;

async function generateJsonWithFallback(prompt, temperature = 0.3) {
  let lastErr = null;
  for (let i = 0; i < ANALYSIS_FALLBACK_MODELS.length; i++) {
    const candidate = ANALYSIS_FALLBACK_MODELS[i];
    try {
      return await executeWithFallback(async (genAI) => {
        const model = genAI.getGenerativeModel({ model: candidate }, { timeout: ANALYSIS_TIMEOUT_MS });
        const result = await model.generateContent(
          {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature },
          },
          { timeout: ANALYSIS_TIMEOUT_MS }
        );
        return result.response.text();
      });
    } catch (err) {
      lastErr = err;
      const retryable = err?.status === 429 || err?.status === 503 || err?.status === 500 || err?.status === 404 ||
        /quota|rate limit|high demand|service unavailable|not found|fetch failed|timed out|timeout|aborted/i.test(err?.message || '');
      if (!retryable || i === ANALYSIS_FALLBACK_MODELS.length - 1) throw err;
    }
  }
  throw lastErr || new Error('AI request failed.');
}

const ML_DISCLAIMER =
  'This is an automated language-pattern prediction from a machine-learning model. It is not a clinical assessment or diagnosis.';

// ─── Self-reported emotions (no AI) ────────────────────────────────────────────

const FEELING_WORDS = [
  'happy', 'sad', 'tired', 'anxious', 'calm', 'stressed', 'excited', 'grateful', 'lonely', 'angry', 'frustrated',
  'content', 'relaxed', 'overwhelmed', 'hopeful', 'bored', 'nervous', 'motivated', 'proud', 'peaceful', 'energetic',
  'exhausted', 'worried', 'upset', 'okay', 'ok', 'fine', 'good', 'great', 'low', 'irritated', 'confused', 'productive',
  'sleepy', 'joyful', 'scared', 'relieved', 'disappointed', 'satisfied', 'restless', 'focused', 'loved', 'hurt',
  'drained', 'cheerful', 'down', 'meh', 'awesome', 'amazing', 'terrible', 'awful', 'bad', 'better', 'refreshed',
  'inspired', 'curious', 'annoyed', 'tense', 'heavy', 'light', 'numb', 'safe', 'confident', 'insecure', 'guilty',
  'ashamed', 'jealous', 'afraid', 'fearful', 'thankful', 'blessed', 'lazy', 'sick', 'unwell', 'emotional', 'mixed',
];
const FEELING_SET = new Set(FEELING_WORDS);
const NEGATORS = new Set(['not', 'no', "n't", 'never', 'hardly', 'barely']);

/** Pulls feeling words the user actually wrote, keeping simple negations ("not happy"). */
function extractFeelingWords(text = '') {
  const tokens = String(text).toLowerCase().replace(/n't\b/g, " n't").replace(/[^a-z'\s]/g, ' ').split(/\s+/).filter(Boolean);
  const found = [];
  tokens.forEach((t, i) => {
    if (!FEELING_SET.has(t)) return;
    const prev = tokens[i - 1];
    const prev2 = tokens[i - 2];
    const negated = NEGATORS.has(prev) || (NEGATORS.has(prev2) && ['very', 'so', 'too', 'that', 'really', 'feeling', 'feel', 'that'].includes(prev));
    found.push(negated ? `not ${t}` : t);
  });
  return [...new Set(found)];
}

/** Builds the self-reported emotion record straight from the user's verified words. */
function buildSelfReported(content) {
  const ci = content?.emotionalCheckIn || {};
  const periods = {};
  let reported = false;
  for (const p of CHECKIN_PERIODS) {
    const text = (ci[p] || '').trim();
    if (text) reported = true;
    periods[p] = { text, feelings: extractFeelingWords(text) };
  }
  const rating = content?.dayRating ?? null;
  return { reported: reported || rating != null, periods, dayRating: rating };
}

// ─── Gemini: DayFrame daily reflection ─────────────────────────────────────────

function parseJson(text) {
  const cleaned = String(text || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(cleaned); } catch {
    const s = cleaned.indexOf('{'); const e = cleaned.lastIndexOf('}');
    if (s >= 0 && e > s) return JSON.parse(cleaned.slice(s, e + 1));
    throw new Error('AI returned an unexpected format.');
  }
}

const strList = (v, max = 8) => (Array.isArray(v) ? v : [])
  .map((x) => (typeof x === 'string' ? x : x?.text || ''))
  .map((x) => x.trim()).filter(Boolean).slice(0, max).map((x) => x.slice(0, 400));
const str = (v, max = 1500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const ANALYSIS_RULES = `RULES (follow strictly):
- Base everything ONLY on the person's own written words provided below. Do not invent events, people, or feelings.
- Emotions: mention only feelings the person explicitly reported. Never infer emotions from writing style or handwriting.
- If the emotional check-in is empty, say nothing about how they felt — a missing check-in is NOT a negative sign.
- Do NOT diagnose, label conditions, or make claims about mental health. Use warm, non-clinical, everyday language.
- "possibleRecurringConcerns" must only list difficulties the person themselves wrote about on more than one day in the material provided; otherwise return [].
- Speak to the person as "you". Keep it gentle, specific and brief.`;

async function generateDailyReflection(content, recentEntries = []) {
  const recent = recentEntries
    .map((e) => {
      const c = e.structuredContent || {};
      const bits = [c.challenges && `difficult: ${c.challenges.slice(0, 200)}`, (e.categories || []).length && `themes: ${e.categories.join(', ')}`]
        .filter(Boolean).join(' | ');
      return bits ? `- [${journalDateToIso(e.journalDate)}] ${bits}` : null;
    })
    .filter(Boolean)
    .slice(0, 14)
    .join('\n');

  const prompt = `You are MindMirror's reflective companion. Write a short reflection on ONE handwritten daily journal entry that the person has already reviewed and corrected.

${ANALYSIS_RULES}

TODAY'S VERIFIED ENTRY (JSON, the person's words):
${JSON.stringify(content, null, 2)}

EARLIER DAYFRAME ENTRIES (the person's own words, for spotting recurring themes only):
${recent || '(none)'}

Return ONLY JSON:
{
  "dailySummary": "2-3 sentences summarising the day in your own words",
  "themes": ["short lowercase theme", "..."],
  "importantActivities": ["..."],
  "positiveExperiences": ["..."],
  "challenges": ["..."],
  "personalReflections": ["insights or learnings the person expressed"],
  "possibleRecurringConcerns": ["..."],
  "categories": ["1-4 short category tags such as work, study, family, health, friends, creativity, rest"],
  "gentleReflection": "one encouraging, non-prescriptive sentence"
}`;

  const raw = await generateJsonWithFallback(prompt, 0.3);
  const r = parseJson(raw);
  return {
    dailySummary: str(r.dailySummary),
    themes: strList(r.themes, 8).map((t) => t.toLowerCase().slice(0, 60)),
    importantActivities: strList(r.importantActivities),
    positiveExperiences: strList(r.positiveExperiences),
    challenges: strList(r.challenges),
    personalReflections: strList(r.personalReflections),
    possibleRecurringConcerns: strList(r.possibleRecurringConcerns, 5),
    categories: strList(r.categories, 4).map((t) => t.toLowerCase().slice(0, 40)),
    gentleReflection: str(r.gentleReflection, 400),
  };
}

// ─── Linked JournalEntry (bridge into existing features) ───────────────────────

async function upsertLinkedJournalEntry(entry, text) {
  let linked = entry.linkedJournalEntry
    ? await JournalEntry.findOne({ _id: entry.linkedJournalEntry, user: entry.user })
    : null;
  const created = !linked;
  if (!linked) {
    linked = new JournalEntry({
      user: entry.user,
      text,
      date: entry.journalDate,
      sentiment: 'neutral',
      risk_level: 'none',
      source: 'dayframe',
      dayFrameEntry: entry._id,
    });
  } else {
    linked.text = text;
    linked.date = entry.journalDate;
  }
  await linked.save();
  return { linked, created };
}

function applyContextualAnalysis(linked, analysis, ml) {
  if (analysis) {
    linked.mood_score = Number.isFinite(+analysis.mood_score) ? Math.min(10, Math.max(1, +analysis.mood_score)) : undefined;
    linked.themes = analysis.themes || [];
    linked.triggers = analysis.triggers || [];
    linked.sentiment = analysis.sentiment || 'neutral';
    linked.summary = analysis.summary || '';
    linked.coping_suggestions = analysis.coping_suggestions || [];
    linked.trend = analysis.trend || 'unknown';
    linked.related_memories = analysis.related_memories || [];
    linked.risk_level = analysis.risk_level || 'none';
    linked.needs_support = Boolean(analysis.needs_support);
    linked.emotions = analysis.emotions || [];
    linked.stress_level = analysis.stress_level || undefined;
    linked.anxiety_level = analysis.anxiety_level || undefined;
    linked.burnout_signal = Boolean(analysis.burnout_signal);
    linked.distortions = analysis.distortions || [];
    linked.growth_suggestion = analysis.growth_suggestion || '';
    linked.affirmation = analysis.affirmation || '';
  }
  if (ml) linked.ml_analysis = ml;
}

async function buildSupportPayload(userId, riskLevel, mlResult) {
  const isCrisis = riskLevel === 'moderate' || riskLevel === 'high' ||
    (mlResult?.label === 'suicidal' && (mlResult?.confidence || 0) >= 0.5);
  if (!isCrisis) return null;
  const FutureSelfMessage = require('../models/FutureSelfMessage');
  // Not .lean(): the message text is encrypted at rest and only decrypted by schema getters.
  const doc = await FutureSelfMessage.findOne({ user: userId });
  const futureSelf = doc ? doc.toObject({ getters: true }) : null;
  return {
    ...CRISIS_RESOURCES,
    isSafetyMode: true,
    riskLevel: riskLevel === 'moderate' || riskLevel === 'high' ? riskLevel : 'high',
    groundingMessage: futureSelf
      ? { messageType: futureSelf.messageType, text: futureSelf.text, mediaUrl: futureSelf.mediaUrl, promptUsed: futureSelf.promptUsed, createdAt: futureSelf.createdAt }
      : null,
  };
}

/**
 * Runs after the user verifies (or re-verifies) an entry.
 * Persistence first: the entry is already saved; AI failures never lose data.
 * @returns {Promise<{entry, support, aiError}>}
 */
async function processVerifiedEntry(entryId, user) {
  const entry = await DayFrameEntry.findOne({ _id: entryId, user: user._id });
  if (!entry || !entry.userVerified) throw Object.assign(new Error('Entry not verified.'), { status: 400 });

  const content = entry.structuredContent || {};
  const text = structuredToJournalText(content);
  entry.verifiedText = text;

  const selfReported = buildSelfReported(content);

  // 1. Mirror into the existing journal system (always — it's the user's own verified writing)
  const { linked, created } = await upsertLinkedJournalEntry(entry, text);
  entry.linkedJournalEntry = linked._id;
  cache.invalidatePrefix(`reflection:${user._id}`);
  cache.invalidatePrefix(`dayframe:${user._id}`);

  // 2. Respect AI-analysis consent
  const consent = user.aiConsent?.dayFrameAnalysis !== false;
  if (!consent) {
    entry.aiAnalysis = { selfReported, modelPrediction: null, daily: null };
    entry.aiAnalysisStatus = 'skipped_no_consent';
    entry.aiAnalysisError = '';
    entry.categories = [];
    await entry.save();
    return { entry, support: null, aiError: null };
  }

  entry.aiAnalysisStatus = 'pending';
  await entry.save();

  const hasGemini = getApiKeys().length > 0;
  const previousEntries = await JournalEntry.find({ user: user._id, _id: { $ne: linked._id } })
    .sort({ date: -1 }).limit(15);
  const recentDayFrame = await DayFrameEntry.find({
    user: user._id, userVerified: true, _id: { $ne: entry._id },
    journalDate: { $gte: new Date(entry.journalDate.getTime() - 30 * 86400000), $lte: entry.journalDate },
  }).sort({ journalDate: -1 }).limit(14);

  const errors = [];
  const settle = (p, label) => p.catch((e) => { errors.push(`${label}: ${e.message}`); return null; });

  const [mlResult, contextual, daily, vec] = await Promise.all([
    settle(classifyJournal(text), 'DistilBERT'),
    hasGemini
      ? settle(analyzeJournalEntry(text, previousEntries.map((d) => d.toObject({ getters: true })), null, user.language || 'en', user.supportPreferences || {}), 'Gemini analysis')
      : Promise.resolve(null),
    hasGemini ? settle(generateDailyReflection(content, recentDayFrame), 'Daily reflection') : Promise.resolve(null),
    hasGemini ? settle(generateEmbedding(text), 'Embedding') : Promise.resolve(null),
  ]);
  if (!hasGemini) errors.push('No Gemini API key configured on server.');

  const ml = mlResult?.available
    ? { label: mlResult.label, confidence: mlResult.confidence, scores: mlResult.scores || {} }
    : null;

  // 3. Existing contextual analysis + DistilBERT on the linked JournalEntry
  applyContextualAnalysis(linked, contextual, ml);
  await linked.save();
  if (vec) await JournalEntry.updateOne({ _id: linked._id }, { embedding: vec });
  if (created) extractAndSaveActions(text, 'JournalEntry', linked._id, user._id); // first verification only

  // 4. DayFrame's own analysis — stored apart from the user's words
  entry.aiAnalysis = {
    selfReported,
    daily,
    modelPrediction: ml ? { ...ml, disclaimer: ML_DISCLAIMER } : null,
    contextualSummary: contextual?.summary || '',
    generatedWith: { reflectionModel: daily ? ANALYSIS_MODEL : null, classifier: ml ? 'mindmirror-distilbert' : null },
  };
  entry.mlPrediction = ml || { label: null, confidence: null, scores: {} };
  entry.categories = [...new Set([...(daily?.categories || []), ...(daily?.themes || []).slice(0, 2)])].slice(0, 6);
  if (vec) entry.embedding = vec;
  const anySucceeded = Boolean(daily || contextual || ml || vec);
  entry.aiAnalysisStatus = errors.length === 0 ? 'complete' : anySucceeded ? 'partial' : 'failed';
  entry.aiAnalysisError = errors.join(' · ').slice(0, 1000);
  entry.aiAnalyzedAt = new Date();
  await entry.save();

  const support = await buildSupportPayload(user._id, contextual?.risk_level, mlResult);
  return { entry, support, aiError: errors.length ? 'Some AI insights could not be generated right now, but your journal is safely saved.' : null };
}

// ─── Weekly / monthly aggregation ──────────────────────────────────────────────

function countTop(values, limit = 10) {
  const map = new Map();
  for (const v of values) {
    const k = String(v || '').trim().toLowerCase();
    if (!k) continue;
    map.set(k, (map.get(k) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

/**
 * Pure aggregation over verified entries (already decrypted docs/objects).
 * Missing check-ins are counted as "not reported" — never as negative.
 */
function aggregateEntries(entries, { from, to }) {
  const verified = entries.filter((e) => e.userVerified);
  const days = new Set(verified.map((e) => journalDateToIso(e.journalDate)));

  const feelingsAll = [];
  const feelingsByPeriod = Object.fromEntries(CHECKIN_PERIODS.map((p) => [p, []]));
  const ratings = [];
  let checkInsReported = 0;
  const activities = [];
  const gratitude = [];
  const themes = [];
  const timeline = [];
  const sectionCompletion = Object.fromEntries(SECTIONS.map((s) => [s.key, 0]));

  for (const e of verified) {
    const c = e.structuredContent || {};
    const iso = journalDateToIso(e.journalDate);
    const sr = buildSelfReported(c);
    if (sr.reported) checkInsReported += 1;
    for (const p of CHECKIN_PERIODS) {
      feelingsByPeriod[p].push(...sr.periods[p].feelings);
      feelingsAll.push(...sr.periods[p].feelings);
    }
    if (c.dayRating) ratings.push({ date: iso, rating: c.dayRating });
    activities.push(...(c.activities || []));
    gratitude.push(...(c.gratitude || []));
    themes.push(...(e.aiAnalysis?.daily?.themes || []), ...(e.categories || []));
    for (const s of SECTIONS) if (sectionHasContent(c, s.key)) sectionCompletion[s.key] += 1;
    timeline.push({
      id: e._id,
      date: iso,
      dayRating: c.dayRating ?? null,
      feelings: [...new Set(CHECKIN_PERIODS.flatMap((p) => sr.periods[p].feelings))],
      checkInReported: sr.reported,
      summary: e.aiAnalysis?.daily?.dailySummary || '',
      challenges: c.challenges || '',
      positiveMoments: c.positiveMoments || '',
    });
  }
  timeline.sort((a, b) => a.date.localeCompare(b.date));

  const avg = ratings.length ? Math.round((ratings.reduce((a, r) => a + r.rating, 0) / ratings.length) * 10) / 10 : null;

  return {
    range: { from, to },
    totals: {
      entries: verified.length,
      daysJournaled: days.size,
      checkInsReported,
      checkInsNotReported: verified.length - checkInsReported,
      tablet: verified.filter((e) => e.inputMethod === 'tablet').length,
      paper: verified.filter((e) => e.inputMethod === 'paper').length,
    },
    selfReported: {
      note: 'Built only from feelings you wrote in your emotional check-ins. Days without a check-in are left out, not counted as negative.',
      topFeelings: countTop(feelingsAll, 12),
      byPeriod: Object.fromEntries(CHECKIN_PERIODS.map((p) => [p, countTop(feelingsByPeriod[p], 6)])),
      dayRatings: ratings.sort((a, b) => a.date.localeCompare(b.date)),
      averageDayRating: avg,
    },
    topActivities: countTop(activities, 12),
    gratitude: countTop(gratitude, 12),
    themes: countTop(themes, 10),
    sectionCompletion,
    timeline,
  };
}

async function generatePeriodNarrative(entries, { label }) {
  const material = entries
    .filter((e) => e.userVerified)
    .sort((a, b) => a.journalDate - b.journalDate)
    .map((e) => `[${journalDateToIso(e.journalDate)}]\n${structuredToJournalText(e.structuredContent || {}).slice(0, 1800)}`)
    .join('\n\n---\n\n')
    .slice(0, 60000);
  if (!material) return null;

  const prompt = `You are MindMirror's reflective companion. Look across ${label} of handwritten journal entries the person has verified.

${ANALYSIS_RULES}

ENTRIES:
${material}

Return ONLY JSON:
{
  "summary": "3-4 sentence overview of this period",
  "recurringThemes": ["..."],
  "selfReportedEmotionalPatterns": "1-2 sentences using ONLY feelings explicitly written in check-ins; if none were written, return an empty string",
  "importantActivities": ["..."],
  "positiveExperiences": ["..."],
  "challenges": ["..."],
  "possibleRecurringConcerns": ["..."],
  "gentleReflection": "one encouraging sentence"
}`;

  const raw = await generateJsonWithFallback(prompt, 0.3);
  const r = parseJson(raw);
  return {
    summary: str(r.summary, 2000),
    recurringThemes: strList(r.recurringThemes),
    selfReportedEmotionalPatterns: str(r.selfReportedEmotionalPatterns, 800),
    importantActivities: strList(r.importantActivities),
    positiveExperiences: strList(r.positiveExperiences),
    challenges: strList(r.challenges),
    possibleRecurringConcerns: strList(r.possibleRecurringConcerns, 5),
    gentleReflection: str(r.gentleReflection, 400),
  };
}

module.exports = {
  processVerifiedEntry,
  aggregateEntries,
  generatePeriodNarrative,
  generateDailyReflection,
  buildSelfReported,
  extractFeelingWords,
  ML_DISCLAIMER,
  _internal: { upsertLinkedJournalEntry, applyContextualAnalysis, buildSupportPayload, logger },
};
