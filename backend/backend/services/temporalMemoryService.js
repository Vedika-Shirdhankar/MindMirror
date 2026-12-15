// services/temporalMemoryService.js
// Temporal Memory Engine — relationships between memories across dates.
//
//  • connections(memory)  : semantically related memories (embedding cosine) + shared topics,
//                           labelled earlier/later with the gap, deterministic reasons, and an
//                           optional Gemini check that can REJECT weak links.
//  • threads(memories)    : chains of related memories over time (mutual-kNN graph on
//                           embeddings → connected components, ordered chronologically).
//  • recurringTopics      : topics that appear on several distinct days.
// Thresholds are deliberately conservative: no link is better than a made-up link.

const { cosineSimilarity } = require('../utils/embeddings');
const { executeWithFallback, getApiKeys } = require('../utils/geminiHelper');
const { cache } = require('../utils/cache');
const crypto = require('crypto');
const config = require('../config');
const { excerpt, aiAllowed } = require('./memoryService');

const LINK_THRESHOLD = Number(process.env.MEMORY_LINK_THRESHOLD) || 0.75;   // memory ↔ memory
const THREAD_THRESHOLD = Number(process.env.MEMORY_THREAD_THRESHOLD) || 0.78;
const MODEL = process.env.GEMINI_MODEL || config.gemini.model || 'gemini-2.0-flash';
const DAY = 86400000;

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / DAY);

function similarity(a, b) {
  if (!Array.isArray(a?.embedding) || !Array.isArray(b?.embedding)) return null;
  if (!a.embedding.length || a.embedding.length !== b.embedding.length) return null;
  return cosineSimilarity(a.embedding, b.embedding);
}

function relationLabel(days) {
  if (days === 0) return 'same day';
  const abs = Math.abs(days);
  const span = abs < 14 ? `${abs} day${abs === 1 ? '' : 's'}` : abs < 60 ? `${Math.round(abs / 7)} weeks` : abs < 730 ? `${Math.round(abs / 30)} months` : `${Math.round(abs / 365)} years`;
  return days < 0 ? `${span} earlier` : `${span} later`;
}

/**
 * Deterministic connections for one memory. `pool` = other index rows (with embeddings).
 * A candidate qualifies only if it is semantically close (≥ LINK_THRESHOLD) or, when no
 * embeddings exist, shares at least two topics.
 */
function findConnections(memory, pool, { limit = 6 } = {}) {
  const topicsA = new Set(memory.topics || []);
  const out = [];
  for (const other of pool) {
    if (String(other._id) === String(memory._id)) continue;
    const sim = similarity(memory, other);
    const shared = (other.topics || []).filter((t) => topicsA.has(t));
    const qualifies = sim != null ? sim >= LINK_THRESHOLD : shared.length >= 2;
    if (!qualifies) continue;

    const days = daysBetween(memory.date, other.date);
    const reasons = [];
    if (sim != null) reasons.push(sim >= 0.85 ? 'Very similar content' : 'Similar content');
    if (shared.length) reasons.push(`Both mention ${shared.slice(0, 3).join(', ')}`);
    let kind = 'related';
    const a = memory.signals || {}; const b = other.signals || {};
    if (days < 0 && b.hasGoals && a.hasAchievement) { kind = 'goal-progress'; reasons.push('The earlier entry mentions a goal; this one mentions completing something'); }
    else if (days > 0 && a.hasGoals && b.hasAchievement) { kind = 'goal-progress'; reasons.push('This entry mentions a goal; the later one mentions completing something'); }
    else if (shared.length && sim != null && sim >= 0.8) kind = 'recurring-theme';

    out.push({
      memory: other,
      similarity: sim == null ? null : Math.round(sim * 1000) / 1000,
      sharedTopics: shared,
      daysApart: days,
      relation: relationLabel(days),
      direction: days < 0 ? 'earlier' : days > 0 ? 'later' : 'same-day',
      kind,
      reasons,
      score: (sim ?? 0.5) + shared.length * 0.03 + (kind === 'goal-progress' ? 0.05 : 0),
    });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}

/**
 * Asks Gemini to confirm/explain candidate connections. Candidates it marks unrelated are
 * dropped. Every explanation must rest on the two excerpts shown — nothing else.
 */
async function explainConnections(source, candidates, { user } = {}) {
  const allowed = candidates.filter((c) => aiAllowed(c.memory, user));
  if (!allowed.length || !getApiKeys().length || !aiAllowed(source, user)) return { candidates, aiChecked: false };

  const key = `memlink:${crypto.createHash('sha1').update([source._id, source.contentHash, ...allowed.map((c) => `${c.memory._id}:${c.memory.contentHash}`)].join('|')).digest('hex')}`;
  let verdicts = cache.get(key);
  if (!verdicts) {
    const prompt = `You check whether journal entries written by the same person are genuinely connected.
Rules: use ONLY the excerpts. Do not invent events, feelings or causes. If the link is weak or coincidental, mark it unrelated.
Explanations: max 22 words, plain language, second person ("you"). No diagnosis or clinical language.

ENTRY [S] (${isoDay(source.date)}):
"""${excerpt(source.text, 900)}"""

CANDIDATES:
${allowed.map((c, i) => `[${i + 1}] (${isoDay(c.memory.date)}, ${c.relation}) """${excerpt(c.memory.text, 600)}"""`).join('\n')}

Return ONLY JSON: {"links":[{"n":1,"related":true,"type":"continuation|same-topic|goal-progress|contrast","explanation":"..."}]}`;
    try {
      const raw = await executeWithFallback(async (genAI) => {
        const model = genAI.getGenerativeModel({ model: MODEL });
        const r = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } });
        return r.response.text();
      });
      verdicts = JSON.parse(String(raw).replace(/```json|```/g, '').trim()).links || [];
      cache.set(key, verdicts, 24 * 3600 * 1000);
    } catch {
      return { candidates, aiChecked: false };
    }
  }

  const byN = new Map(verdicts.map((v) => [Number(v.n), v]));
  const result = [];
  for (const c of candidates) {
    const i = allowed.indexOf(c);
    if (i === -1) { result.push(c); continue; } // not sent to AI (consent) — keep deterministic link
    const v = byN.get(i + 1);
    if (v && v.related === false) continue;   // AI says not genuinely related → drop
    if (v && typeof v.explanation === 'string' && v.explanation.trim()) {
      result.push({ ...c, explanation: v.explanation.trim().slice(0, 200), kind: ['continuation', 'same-topic', 'goal-progress', 'contrast'].includes(v.type) ? v.type : c.kind });
    } else result.push(c);
  }
  return { candidates: result, aiChecked: true };
}

/** Topics that occur on at least `minDays` distinct days. */
function recurringTopics(memories, { minDays = 2, limit = 20 } = {}) {
  const map = new Map();
  for (const m of memories) {
    for (const t of m.topics || []) {
      if (!map.has(t)) map.set(t, { topic: t, days: new Set(), memoryIds: [], first: m.date, last: m.date });
      const e = map.get(t);
      e.days.add(isoDay(m.date));
      e.memoryIds.push(String(m._id));
      if (m.date < e.first) e.first = m.date;
      if (m.date > e.last) e.last = m.date;
    }
  }
  return [...map.values()]
    .filter((e) => e.days.size >= minDays)
    .map((e) => ({ topic: e.topic, days: e.days.size, count: e.memoryIds.length, memoryIds: e.memoryIds, first: isoDay(e.first), last: isoDay(e.last) }))
    .sort((a, b) => b.days - a.days || b.count - a.count)
    .slice(0, limit);
}

/**
 * Threads: memories linked through a mutual-kNN similarity graph (k = 3, cosine ≥ THREAD_THRESHOLD).
 * Mutual neighbours keep hub entries from merging everything into one blob.
 * Returns chronological chains of ≥ minSize memories spanning ≥ 2 distinct days.
 */
function buildThreads(memories, { k = 3, minSize = 3 } = {}) {
  const ms = memories.filter((m) => Array.isArray(m.embedding) && m.embedding.length);
  const n = ms.length;
  if (n < minSize) return [];
  const neigh = ms.map((m, i) => {
    const scored = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const s = similarity(m, ms[j]);
      if (s != null && s >= THREAD_THRESHOLD) scored.push([j, s]);
    }
    return new Set(scored.sort((a, b) => b[1] - a[1]).slice(0, k).map(([j]) => j));
  });
  const parent = ms.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (let i = 0; i < n; i++) for (const j of neigh[i]) if (neigh[j].has(i)) parent[find(i)] = find(j);

  // Dense clusters: an entry can lose every "mutual top-k" contest and end up alone even though
  // it clearly belongs. Attach such singletons to their single best neighbour if it is a strong match.
  const sizes = new Map();
  for (let i = 0; i < n; i++) sizes.set(find(i), (sizes.get(find(i)) || 0) + 1);
  for (let i = 0; i < n; i++) {
    if (sizes.get(find(i)) !== 1) continue;
    let best = -1; let bestSim = -1;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const s = similarity(ms[i], ms[j]);
      if (s != null && s > bestSim) { bestSim = s; best = j; }
    }
    if (best >= 0 && bestSim >= THREAD_THRESHOLD + 0.04) parent[find(i)] = find(best);
  }

  const groups = new Map();
  ms.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });

  return [...groups.values()]
    .filter((g) => g.length >= minSize && new Set(g.map((m) => isoDay(m.date))).size >= 2)
    .map((g) => {
      const sorted = [...g].sort((a, b) => new Date(a.date) - new Date(b.date));
      const topicCounts = new Map();
      sorted.forEach((m) => (m.topics || []).forEach((t) => topicCounts.set(t, (topicCounts.get(t) || 0) + 1)));
      const shared = [...topicCounts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).map(([t]) => t);
      const id = crypto.createHash('sha1').update(sorted.map((m) => String(m._id)).join(',')).digest('hex').slice(0, 12);
      return {
        id,
        memories: sorted,
        from: isoDay(sorted[0].date),
        to: isoDay(sorted[sorted.length - 1].date),
        spanDays: daysBetween(sorted[0].date, sorted[sorted.length - 1].date),
        sharedTopics: shared.slice(0, 5),
        label: shared[0] ? shared[0][0].toUpperCase() + shared[0].slice(1) : null,
      };
    })
    .sort((a, b) => b.memories.length - a.memories.length);
}

/**
 * Optional Gemini naming of threads. A thread the model cannot name from the excerpts
 * keeps its topic label (or "Related entries"). Cached per thread id.
 */
async function labelThreads(threads, hydratedById, { user } = {}) {
  if (!threads.length || !getApiKeys().length) return threads;
  const todo = threads.filter((t) => !cache.get(`memthread:${t.id}`) && t.memories.every((m) => aiAllowed(m, user))).slice(0, 6);
  if (todo.length) {
    const prompt = `Name each group of journal entries written by one person over time. Use ONLY the excerpts.
If the entries do not share a clear subject, return "label": null. Labels: 2-5 words, title case, no clinical terms.
Also give "summary": one sentence (max 25 words) describing how the subject develops across the dates, only as written.

${todo.map((t, i) => `GROUP ${i + 1}:\n${t.memories.slice(0, 6).map((m) => `- (${isoDay(m.date)}) ${excerpt(hydratedById.get(String(m._id)) || '', 220)}`).join('\n')}`).join('\n\n')}

Return ONLY JSON: {"groups":[{"n":1,"label":"...","summary":"..."}]}`;
    try {
      const raw = await executeWithFallback(async (genAI) => {
        const model = genAI.getGenerativeModel({ model: MODEL });
        const r = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } });
        return r.response.text();
      });
      const groups = JSON.parse(String(raw).replace(/```json|```/g, '').trim()).groups || [];
      groups.forEach((g) => {
        const t = todo[Number(g.n) - 1];
        if (t) cache.set(`memthread:${t.id}`, { label: typeof g.label === 'string' ? g.label.slice(0, 60) : null, summary: typeof g.summary === 'string' ? g.summary.slice(0, 220) : '' }, 24 * 3600 * 1000);
      });
    } catch { /* keep deterministic labels */ }
  }
  return threads.map((t) => {
    const c = cache.get(`memthread:${t.id}`);
    return { ...t, label: c?.label || t.label || 'Related entries', summary: c?.summary || '', aiLabelled: Boolean(c?.label) };
  });
}

module.exports = {
  findConnections,
  explainConnections,
  recurringTopics,
  buildThreads,
  labelThreads,
  relationLabel,
  LINK_THRESHOLD,
  THREAD_THRESHOLD,
};
