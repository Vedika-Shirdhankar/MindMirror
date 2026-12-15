// services/reflectionStudioService.js
// Reflection Studio — daily / weekly / monthly / yearly reflections built ONLY from stored data.
//
//  facts      : deterministic numbers, topics, activities, self-reported feelings (no AI)
//  narrative  : optional Gemini synthesis; every bullet must cite the entries it came from,
//               un-cited bullets are discarded. Cached in MemoryReflection keyed by a hash of the
//               source memories, so the same period is never re-generated unless entries change.

const crypto = require('crypto');
const MemoryReflection = require('../models/MemoryReflection');
const DayFrameEntry = require('../models/DayFrameEntry');
const memoryService = require('./memoryService');
const { aggregateEntries } = require('./dayframeAnalysisService');
const { executeWithFallback, getApiKeys } = require('../utils/geminiHelper');
const { startOfWeek, addDays, monthRange, todayInTimezone } = require('../utils/dayframeQuery');
const config = require('../config');

const MODEL = process.env.GEMINI_MODEL || config.gemini.model || 'gemini-2.0-flash';
const PERIODS = ['day', 'week', 'month', 'year'];

const SECTIONS = {
  day: [['summary', 'Daily summary'], ['importantActivities', 'Important activities'], ['positiveExperiences', 'Positive experiences'], ['challenges', 'Challenges']],
  week: [['importantMoments', 'Important moments'], ['recurringThemes', 'Recurring themes'], ['achievements', 'Documented achievements'], ['challenges', 'Challenges'], ['goalProgress', 'Goal progress']],
  month: [['highlights', 'Monthly highlights'], ['recurringTopics', 'Recurring topics'], ['activities', 'Activities'], ['achievements', 'Achievements'], ['personalReflections', 'Personal reflections']],
  year: [['importantMemories', 'Important memories'], ['milestones', 'Major milestones'], ['goalsAndAchievements', 'Goals and achievements'], ['interests', 'Personal interests'], ['recurringThemes', 'Recurring themes'], ['documentedGrowth', 'Documented growth']],
};

function periodRange(period, anchor) {
  const [y, m] = anchor.split('-').map(Number);
  if (period === 'day') return { from: anchor, to: anchor };
  if (period === 'week') { const from = startOfWeek(anchor); return { from, to: addDays(from, 6) }; }
  if (period === 'month') return monthRange(y, m);
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

function previousRange(period, from) {
  if (period === 'day') return periodRange('day', addDays(from, -1));
  if (period === 'week') return periodRange('week', addDays(from, -7));
  if (period === 'month') return periodRange('month', addDays(from, -1));
  return periodRange('year', `${Number(from.slice(0, 4)) - 1}-06-01`);
}

const countTop = (vals, n = 10) => {
  const m = new Map();
  vals.filter(Boolean).forEach((v) => m.set(v, (m.get(v) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([label, count]) => ({ label, count }));
};

async function dayFrameAggregate(userId, range) {
  const docs = await DayFrameEntry.find({
    user: userId, userVerified: true,
    journalDate: { $gte: new Date(`${range.from}T00:00:00Z`), $lte: new Date(`${range.to}T23:59:59Z`) },
  });
  return aggregateEntries(docs.map((d) => d.toObject({ getters: true })), range);
}

/** Deterministic facts for a period — safe to show without any AI. */
async function buildFacts(userId, period, range) {
  const memories = await memoryService.listMemories(userId, range);
  const df = await dayFrameAggregate(userId, range);
  const prevRange = previousRange(period, range.from);
  const prevDf = period === 'day' ? null : await dayFrameAggregate(userId, prevRange);

  const sliders = memories.filter((m) => m.signals?.selfMood?.scale === 'slider10').map((m) => Number(m.signals.selfMood.value));
  const labels = memories.filter((m) => m.signals?.selfMood?.scale === 'label').map((m) => String(m.signals.selfMood.value));

  const feelingsNow = new Map(df.selfReported.topFeelings.map((f) => [f.label, f.count]));
  const feelingsPrev = new Map((prevDf?.selfReported.topFeelings || []).map((f) => [f.label, f.count]));
  const emotionalChanges = prevDf && (feelingsNow.size || feelingsPrev.size)
    ? {
      previousRange: prevRange,
      more: [...feelingsNow.entries()].filter(([k, v]) => v > (feelingsPrev.get(k) || 0)).map(([k, v]) => ({ feeling: k, now: v, before: feelingsPrev.get(k) || 0 })).slice(0, 6),
      less: [...feelingsPrev.entries()].filter(([k, v]) => v > (feelingsNow.get(k) || 0)).map(([k, v]) => ({ feeling: k, now: feelingsNow.get(k) || 0, before: v })).slice(0, 6),
      averageDayRating: { now: df.selfReported.averageDayRating, before: prevDf.selfReported.averageDayRating },
    }
    : null;

  return {
    period,
    range,
    counts: {
      memories: memories.length,
      daysWithEntries: new Set(memories.map((m) => new Date(m.date).toISOString().slice(0, 10))).size,
      bySource: countTop(memories.map((m) => m.sourceType), 4),
      goalsMentioned: memories.filter((m) => m.signals?.hasGoals).length,
      achievementsMentioned: memories.filter((m) => m.signals?.hasAchievement).length,
    },
    topics: countTop(memories.flatMap((m) => m.topics || []), 10),
    activities: df.topActivities,
    gratitude: df.gratitude,
    selfReported: {
      note: 'Only feelings and ratings you recorded yourself: DayFrame check-ins, day ratings, Journal mood slider and Journal Studio moods. Days without a check-in are not counted as anything.',
      feelings: df.selfReported.topFeelings,
      byPeriod: df.selfReported.byPeriod,
      dayRatings: df.selfReported.dayRatings,
      averageDayRating: df.selfReported.averageDayRating,
      moodSlider: sliders.length ? { count: sliders.length, average: Math.round((sliders.reduce((a, b) => a + b, 0) / sliders.length) * 10) / 10 } : null,
      studioMoods: countTop(labels, 8),
      checkInsNotReported: df.totals.checkInsNotReported,
    },
    emotionalChanges,
    timeline: memories
      .slice()
      .sort((a, b) => a.date - b.date)
      .map((m) => memoryService.toPublic(m)),
    memoryRows: memories,
  };
}

function sourceHashOf(memories) {
  return crypto.createHash('sha1').update(memories.map((m) => `${m._id}:${m.contentHash}`).sort().join('|')).digest('hex');
}

async function generateNarrative(userId, period, facts, { user }) {
  const rows = facts.memoryRows.filter((m) => memoryService.aiAllowed(m, user));
  if (!rows.length) return null;
  // sample evenly if a long period has many entries
  const sorted = rows.slice().sort((a, b) => a.date - b.date);
  const cap = period === 'year' ? 60 : 40;
  const picked = sorted.length <= cap ? sorted : Array.from({ length: cap }, (_, i) => sorted[Math.floor((i * sorted.length) / cap)]);
  const hydrated = await memoryService.hydrate(userId, picked);
  const perEntry = period === 'year' ? 350 : period === 'month' ? 500 : 900;

  const fields = SECTIONS[period];
  const prompt = `You are writing a ${period} reflection for a private journaling app, from the person's OWN entries below.
Rules:
- Use ONLY the entries. Never invent events, goals, achievements or feelings. If a section has no support, return [] for it.
- Every item MUST cite the entries it is based on with their numbers in "refs".
- Feelings: only mention feelings the person wrote explicitly. Never diagnose; no clinical labels.
- Items: one sentence each (≤ 25 words), second person ("you"). At most 5 items per section.
${period === 'month' && facts.emotionalChanges ? `- Also write "emotionalPatternChanges": 1-2 sentences describing ONLY these self-reported numbers: ${JSON.stringify(facts.emotionalChanges)}. If they are empty, return "".` : ''}

ENTRIES (${facts.range.from} to ${facts.range.to}):
${hydrated.map((h, i) => `[${i + 1}] ${h.date} · ${h.sourceLabel}\n${memoryService.excerpt(h.text, perEntry)}`).join('\n\n')}

Return ONLY JSON with these keys:
{${fields.map(([k]) => `"${k}":[{"text":"...","refs":[1]}]`).join(',')}${period === 'month' ? ',"emotionalPatternChanges":""' : ''},"overview":"2-3 sentence overview citing nothing new"}`;

  const raw = await executeWithFallback(async (genAI) => {
    const model = genAI.getGenerativeModel({ model: MODEL });
    const r = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.25 } });
    return r.response.text();
  });
  const parsed = JSON.parse(String(raw).replace(/```json|```/g, '').trim());

  const sections = {};
  let dropped = 0;
  for (const [key, label] of fields) {
    const items = Array.isArray(parsed[key]) ? parsed[key] : [];
    sections[key] = {
      label,
      items: items.map((it) => {
        const refs = (Array.isArray(it?.refs) ? it.refs : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= hydrated.length);
        if (!refs.length || typeof it.text !== 'string' || !it.text.trim()) { dropped++; return null; }
        return { text: it.text.trim().slice(0, 300), sources: [...new Set(refs)].map((n) => ({ id: hydrated[n - 1].id, sourceId: hydrated[n - 1].sourceId, date: hydrated[n - 1].date, title: hydrated[n - 1].title, sourceType: hydrated[n - 1].sourceType, openUrl: hydrated[n - 1].openUrl })) };
      }).filter(Boolean).slice(0, 5),
    };
  }
  return {
    overview: typeof parsed.overview === 'string' ? parsed.overview.trim().slice(0, 700) : '',
    sections,
    emotionalPatternChanges: period === 'month' && typeof parsed.emotionalPatternChanges === 'string' ? parsed.emotionalPatternChanges.trim().slice(0, 400) : '',
    entriesUsed: hydrated.length,
    entriesInPeriod: rows.length,
    droppedUncitedItems: dropped,
  };
}

/**
 * @param {{period, date, timezone, generate, user}} opts
 */
async function getReflection(userId, { period, date, timezone, generate = false, user }) {
  if (!PERIODS.includes(period)) throw Object.assign(new Error('period must be day, week, month or year.'), { status: 400 });
  const anchor = date || todayInTimezone(timezone);
  const range = periodRange(period, anchor);
  const facts = await buildFacts(userId, period, range);
  const sourceHash = sourceHashOf(facts.memoryRows);

  let cached = await MemoryReflection.findOne({ user: userId, period, from: range.from });
  let narrative = cached?.content || null;
  let narrativeStatus = narrative ? (cached.sourceHash === sourceHash ? 'current' : 'stale') : 'none';
  let narrativeError = null;

  if (generate && facts.memoryRows.length && narrativeStatus !== 'current') {
    if (!getApiKeys().length) narrativeError = 'AI reflections are not configured on the server.';
    else {
      try {
        narrative = await generateNarrative(userId, period, facts, { user });
        if (!cached) cached = new MemoryReflection({ user: userId, period, from: range.from, to: range.to });
        cached.content = narrative;
        cached.sourceHash = sourceHash;
        cached.model = MODEL;
        await cached.save();
        narrativeStatus = 'current';
      } catch (e) {
        narrativeError = 'Could not generate the reflection right now. Your facts below are still accurate.';
      }
    }
  }

  const { memoryRows: _omit, ...publicFacts } = facts;
  return {
    ...publicFacts,
    narrative,
    narrativeStatus,
    narrativeError,
    sections: SECTIONS[period].map(([key, label]) => ({ key, label })),
    disclaimer: 'Reflections describe what you wrote. They are not a diagnosis or assessment.',
  };
}

module.exports = { getReflection, periodRange, previousRange, PERIODS, SECTIONS, _internal: { buildFacts, sourceHashOf } };
