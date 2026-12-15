// services/memoryInsightsService.js
// Life Chapters suggestions, Memory Graph and Life in Numbers — all computed from stored records.

const LifeChapter = require('../models/LifeChapter');
const JournalEntry = require('../models/JournalEntry');
const DayFrameEntry = require('../models/DayFrameEntry');
const VideoReflection = require('../models/VideoReflection');
const StudioEntry = require('../models/StudioEntry');
const memoryService = require('./memoryService');
const temporal = require('./temporalMemoryService');
const { cosineSimilarity } = require('../utils/embeddings');

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const title = (s) => String(s || '').replace(/\b\w/g, (c) => c.toUpperCase());

// ─── Life Chapters: suggestions ───────────────────────────────────────────────

/**
 * Suggests chapters from (a) semantic threads and (b) topics recurring across ≥ 4 days over
 * ≥ 14 days. Suggestions that mostly overlap an existing chapter are skipped. Nothing is
 * saved until the user accepts — and an accepted chapter is fully editable.
 */
async function suggestChapters(userId, { user } = {}) {
  const memories = await memoryService.listMemories(userId, { withEmbedding: true, limit: 1500 });
  if (memories.length < 3) return [];
  const existing = await LifeChapter.find({ user: userId });
  const existingSets = existing.map((c) => new Set(c.memories.map((m) => `${m.sourceType}:${m.sourceId}`)));
  const keyOf = (m) => `${m.sourceType}:${m.sourceId}`;
  const overlapsExisting = (ms) => existingSets.some((set) => ms.filter((m) => set.has(keyOf(m))).length / ms.length > 0.6);

  const out = [];
  const threads = temporal.buildThreads(memories, { minSize: 3 });
  const hydrated = await memoryService.hydrate(userId, threads.flatMap((t) => t.memories).slice(0, 120));
  const textById = new Map(hydrated.map((h) => [h.id, h.text]));
  const labelled = await temporal.labelThreads(threads, textById, { user });
  for (const t of labelled) {
    if (overlapsExisting(t.memories)) continue;
    out.push({
      key: `thread:${t.id}`,
      title: t.label,
      description: t.summary || `${t.memories.length} related entries from ${t.from} to ${t.to}.`,
      reason: `${t.memories.length} entries with closely related content${t.sharedTopics.length ? `, mostly about ${t.sharedTopics.slice(0, 2).join(' and ')}` : ''}.`,
      basis: 'semantic',
      aiNamed: t.aiLabelled,
      from: t.from,
      to: t.to,
      memories: t.memories.map((m) => memoryService.toPublic(m)),
    });
  }

  const byId = new Map(memories.map((m) => [String(m._id), m]));
  for (const rt of temporal.recurringTopics(memories, { minDays: 4, limit: 12 })) {
    const spanDays = (new Date(rt.last) - new Date(rt.first)) / 86400000;
    if (spanDays < 14) continue;
    const ms = rt.memoryIds.map((id) => byId.get(id)).filter(Boolean);
    if (overlapsExisting(ms)) continue;
    if (out.some((s) => s.memories.filter((m) => rt.memoryIds.includes(m.id)).length / ms.length > 0.6)) continue;
    out.push({
      key: `topic:${rt.topic}`,
      title: title(rt.topic),
      description: `Entries where you wrote about ${rt.topic}, ${rt.first} to ${rt.last}.`,
      reason: `“${rt.topic}” appears on ${rt.days} different days.`,
      basis: 'topic',
      aiNamed: false,
      from: rt.first,
      to: rt.last,
      memories: ms.sort((a, b) => a.date - b.date).map((m) => memoryService.toPublic(m)),
    });
  }
  return out.slice(0, 8);
}

// ─── Memory Graph ─────────────────────────────────────────────────────────────

const MAX_MEMORY_NODES = 80;

/**
 * Nodes: memories (kind entry | goal | milestone), topics, activities, chapters.
 * Edges: memory→topic, memory→activity, memory→chapter, and memory↔memory only for strong
 * semantic links (≥ 0.80, at most 2 per memory). Topics/activities need ≥ 2 memories in view,
 * so single-use tags never become clutter.
 */
async function buildGraph(userId, { from, to, category, sourceType, limit = 60 } = {}) {
  let memories = await memoryService.listMemories(userId, { from, to, sourceType, withEmbedding: true, limit: Math.min(MAX_MEMORY_NODES, Math.max(5, limit)) });
  if (category) memories = memories.filter((m) => (m.topics || []).includes(category));
  const chapters = await LifeChapter.find({ user: userId });

  const nodes = [];
  const edges = [];
  const edgeSet = new Set();
  const addEdge = (source, target, kind, extra = {}) => {
    const id = `${source}->${target}`;
    if (edgeSet.has(id) || edgeSet.has(`${target}->${source}`)) return;
    edgeSet.add(id);
    edges.push({ id, source, target, kind, ...extra });
  };

  for (const m of memories) {
    const pub = memoryService.toPublic(m);
    nodes.push({
      id: `m:${pub.id}`,
      type: 'memory',
      kind: m.signals?.hasAchievement ? 'milestone' : m.signals?.hasGoals ? 'goal' : 'entry',
      label: pub.title || '(untitled)',
      date: pub.date,
      sourceType: pub.sourceType,
      topics: pub.topics,
      memory: pub,
    });
  }

  const tally = (getter) => {
    const map = new Map();
    memories.forEach((m) => getter(m).forEach((t) => { if (!map.has(t)) map.set(t, []); map.get(t).push(m); }));
    return [...map.entries()].filter(([, ms]) => ms.length >= 2);
  };
  for (const [topic, ms] of tally((m) => m.categories || []).slice(0, 25)) {
    nodes.push({ id: `t:${topic}`, type: 'topic', label: topic, count: ms.length });
    ms.forEach((m) => addEdge(`m:${m._id}`, `t:${topic}`, 'about'));
  }
  for (const [act, ms] of tally((m) => m.signals?.activities || []).slice(0, 20)) {
    nodes.push({ id: `a:${act}`, type: 'activity', label: act, count: ms.length });
    ms.forEach((m) => addEdge(`m:${m._id}`, `a:${act}`, 'did'));
  }
  const inView = new Set(memories.map((m) => `${m.sourceType}:${m.sourceId}`));
  for (const c of chapters) {
    const members = memories.filter((m) => c.memories.some((cm) => `${cm.sourceType}:${cm.sourceId}` === `${m.sourceType}:${m.sourceId}`));
    if (!members.length) continue;
    nodes.push({ id: `c:${c._id}`, type: 'chapter', label: c.title, color: c.color, count: c.memories.filter((cm) => inView.has(`${cm.sourceType}:${cm.sourceId}`)).length });
    members.forEach((m) => addEdge(`m:${m._id}`, `c:${c._id}`, 'in-chapter'));
  }

  // strong memory ↔ memory links
  const withVec = memories.filter((m) => Array.isArray(m.embedding) && m.embedding.length);
  for (const m of withVec) {
    const best = withVec
      .filter((o) => o !== m && o.embedding.length === m.embedding.length)
      .map((o) => [o, cosineSimilarity(m.embedding, o.embedding)])
      .filter(([, s]) => s >= 0.8)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);
    best.forEach(([o, s]) => addEdge(`m:${m._id}`, `m:${o._id}`, 'similar', { similarity: Math.round(s * 100) / 100 }));
  }

  const allCategories = [...new Set((await memoryService.listMemories(userId, { from, to, limit: 1000 })).flatMap((m) => m.categories || []))].sort();
  return { nodes, edges, filters: { from: from || null, to: to || null, category: category || null, sourceType: sourceType || null, categories: allCategories }, truncated: memories.length >= Math.min(MAX_MEMORY_NODES, limit) };
}

// ─── Life in Numbers ──────────────────────────────────────────────────────────

function streaks(daySet, todayIso) {
  const days = [...daySet].sort();
  let longest = 0; let run = 0; let prev = null;
  for (const d of days) {
    run = prev && (new Date(d) - new Date(prev)) / 86400000 === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  let cursor = new Date(`${todayIso}T00:00:00Z`);
  if (!daySet.has(todayIso)) cursor = new Date(cursor.getTime() - 86400000); // today not written yet doesn't break the streak
  while (daySet.has(cursor.toISOString().slice(0, 10))) { current++; cursor = new Date(cursor.getTime() - 86400000); }
  return { current, longest };
}

async function lifeInNumbers(userId, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const memories = await memoryService.listMemories(userId, { limit: 20000 });
  const [journals, dayframes, videos, studio] = await Promise.all([
    JournalEntry.find({ user: userId }).select('date mood copingUsed next_step source'),
    DayFrameEntry.find({ user: userId, userVerified: true }).select('pages structuredContent journalDate'),
    VideoReflection.find({ user: userId }).select('createdAt'),
    StudioEntry.find({ userId, isDemo: { $ne: true } }).select('mood createdAt'),
  ]);

  const days = new Set(memories.map((m) => isoDay(m.date)));
  const sorted = memories.map((m) => new Date(m.date)).sort((a, b) => a - b);
  const spanWeeks = sorted.length ? Math.max(1, (sorted[sorted.length - 1] - sorted[0]) / (7 * 86400000)) : 0;
  const last = (n) => { const cut = new Date(new Date(`${today}T00:00:00Z`).getTime() - (n - 1) * 86400000).toISOString().slice(0, 10); return [...days].filter((d) => d >= cut && d <= today).length; };

  // monthly activity — last 12 months, by source
  const months = [];
  const [ty, tm] = today.split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(ty, tm - 1 - i, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  const monthly = months.map((mo) => {
    const inMonth = memories.filter((m) => isoDay(m.date).startsWith(mo));
    return { month: mo, total: inMonth.length, journal: inMonth.filter((m) => m.sourceType === 'journal').length, dayframe: inMonth.filter((m) => m.sourceType === 'dayframe').length, video: inMonth.filter((m) => m.sourceType === 'video').length, studio: inMonth.filter((m) => m.sourceType === 'studio').length };
  });

  const countTop = (vals, n) => {
    const map = new Map();
    vals.filter(Boolean).forEach((v) => map.set(v, (map.get(v) || 0) + 1));
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([label, count]) => ({ label, count }));
  };

  const plainJournals = journals.filter((j) => j.source !== 'dayframe');
  const nextSteps = journals.filter((j) => j.next_step?.text);
  const sliderHist = Array.from({ length: 10 }, (_, i) => ({ value: i + 1, count: plainJournals.filter((j) => j.mood === i + 1).length }));
  const ratingHist = Array.from({ length: 5 }, (_, i) => ({ value: i + 1, count: dayframes.filter((d) => d.structuredContent?.dayRating === i + 1).length }));

  return {
    totals: {
      journalEntries: plainJournals.length,
      dayframeEntries: dayframes.length,
      videoReflections: videos.length,
      studioPages: studio.length,
      allMemories: memories.length,
      handwrittenPagesPreserved: dayframes.reduce((a, d) => a + (d.pages?.length || 0), 0),
      wordsWritten: memories.reduce((a, m) => a + (m.wordCount || 0), 0),
    },
    frequency: {
      activeDays: days.size,
      last7Days: last(7),
      last30Days: last(30),
      last90Days: last(90),
      entriesPerWeek: spanWeeks ? Math.round((memories.length / spanWeeks) * 10) / 10 : 0,
      ...streaks(days, today),
      firstEntry: sorted[0] ? isoDay(sorted[0]) : null,
    },
    topTopics: countTop(memories.flatMap((m) => m.categories || []), 10),
    topActivities: countTop([
      ...dayframes.flatMap((d) => (d.structuredContent?.activities || []).map((a) => a.toLowerCase().trim())),
      ...journals.flatMap((j) => (j.copingUsed || []).map((c) => c.replace(/_/g, ' '))),
    ], 10),
    goals: {
      nextStepsSet: nextSteps.length,
      nextStepsCompleted: nextSteps.filter((j) => j.next_step.done).length,
      entriesMentioningGoals: memories.filter((m) => m.signals?.hasGoals).length,
      entriesMentioningAchievements: memories.filter((m) => m.signals?.hasAchievement).length,
      note: nextSteps.length ? null : 'No next steps have been recorded yet, so completed goals can’t be counted. Goal and achievement mentions are counted from your own wording.',
    },
    monthly,
    selfReportedMood: {
      note: 'Only values you set yourself. AI-estimated distress scores are not included.',
      journalMoodSlider: sliderHist,
      dayframeDayRating: ratingHist,
      studioMoods: countTop(studio.map((s) => s.mood), 10),
    },
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { suggestChapters, buildGraph, lifeInNumbers, _internal: { streaks } };
