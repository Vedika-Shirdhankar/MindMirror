// controllers/dayframeController.js
// DayFrame — handwritten daily journal. Every handler scopes queries by req.userId.

const mongoose = require('mongoose');
const DayFrameEntry = require('../models/DayFrameEntry');
const JournalEntry = require('../models/JournalEntry');
const User = require('../models/User');
const storage = require('../services/dayframeStorageService');
const { extractHandwriting } = require('../services/dayframeExtractionService');
const analysis = require('../services/dayframeAnalysisService');
const { generateEmbedding, cosineSimilarity } = require('../utils/embeddings');
const { getApiKeys } = require('../utils/geminiHelper');
const { cache } = require('../utils/cache');
const logger = require('../utils/logger');
const {
  SECTIONS, normalizeStructuredContent, isContentEmpty, countAllMarkers, cleanIsoDate,
  isoToJournalDate, journalDateToIso, sectionToText, sectionHasContent, emptyStructuredContent,
} = require('../utils/dayframeTemplate');
const { parseSearchQuery, todayInTimezone, addDays, startOfWeek, monthRange } = require('../utils/dayframeQuery');

const SECTION_LABELS = Object.fromEntries([...SECTIONS.map((s) => [s.key, s.label]), ['additionalText', 'Other notes']]);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function pageUrl(entryId, index) {
  return `/api/dayframe/entries/${entryId}/pages/${index}`;
}

/** Client-facing shape. Never includes GridFS ids or embeddings. */
function serialize(doc, { full = true } = {}) {
  const o = doc.toJSON();
  const content = o.structuredContent || null;
  const out = {
    _id: o._id,
    userId: o.user,
    inputMethod: o.inputMethod,
    status: o.status,
    journalDate: journalDateToIso(o.journalDate),
    journalDateSource: o.journalDateSource,
    originalImageUrl: o.originalImageUrl,
    pages: (o.pages || []).map((p) => ({ index: p.order, mimeType: p.mimeType, size: p.size, url: pageUrl(o._id, p.order) })),
    structuredContent: content,
    extractionConfidence: o.extractionConfidence || {},
    extractionMethod: o.extractionMethod,
    extractionError: o.extractionError || '',
    uncertainCount: content ? countAllMarkers(content).total : 0,
    userVerified: o.userVerified,
    verifiedAt: o.verifiedAt,
    aiAnalysis: o.aiAnalysis || null,
    aiAnalysisStatus: o.aiAnalysisStatus,
    aiAnalysisError: o.aiAnalysisError || '',
    categories: o.categories || [],
    linkedJournalEntry: o.linkedJournalEntry,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
  if (full) {
    out.extractedText = o.extractedText || '';
    out.originalExtraction = o.originalExtraction || null;
    out.uncertainSegments = o.uncertainSegments || [];
    out.extractionMeta = o.extractionMeta || {};
    out.mlPrediction = o.mlPrediction;
  }
  return out;
}

async function findOwned(req, id, projection) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Journal entry not found.');
  const q = DayFrameEntry.findOne({ _id: id, user: req.userId });
  if (projection) q.select(projection);
  const doc = await q;
  if (!doc) throw httpError(404, 'Journal entry not found.');
  return doc;
}

// ─── Settings / consent ────────────────────────────────────────────────────────

// GET /api/dayframe/settings
async function getSettings(req, res, next) {
  try {
    const user = await User.findById(req.userId).select('aiConsent');
    if (!user) throw httpError(404, 'User not found.');
    res.json({
      aiConsent: {
        dayFrameExtraction: Boolean(user.aiConsent?.dayFrameExtraction),
        dayFrameExtractionAcceptedAt: user.aiConsent?.dayFrameExtractionAcceptedAt || null,
        dayFrameAnalysis: user.aiConsent?.dayFrameAnalysis !== false,
      },
      aiAvailable: getApiKeys().length > 0,
      limits: { maxPages: storage.MAX_PAGES, maxFileSizeMB: storage.MAX_FILE_SIZE_BYTES / (1024 * 1024) },
      sections: SECTIONS,
    });
  } catch (err) { next(err); }
}

// PUT /api/dayframe/settings
async function updateSettings(req, res, next) {
  try {
    const { dayFrameExtraction, dayFrameAnalysis } = req.body || {};
    const set = {};
    if (typeof dayFrameExtraction === 'boolean') {
      set['aiConsent.dayFrameExtraction'] = dayFrameExtraction;
      set['aiConsent.dayFrameExtractionAcceptedAt'] = dayFrameExtraction ? new Date() : null;
    }
    if (typeof dayFrameAnalysis === 'boolean') set['aiConsent.dayFrameAnalysis'] = dayFrameAnalysis;
    if (!Object.keys(set).length) throw httpError(400, 'Nothing to update.');
    await User.updateOne({ _id: req.userId }, { $set: set });
    return getSettings(req, res, next);
  } catch (err) { next(err); }
}

// ─── Upload ────────────────────────────────────────────────────────────────────

// POST /api/dayframe/upload   multipart: pages[] (1–6), inputMethod, journalDate?
async function uploadPages(req, res, next) {
  const savedIds = [];
  try {
    const files = req.files || [];
    if (!files.length) throw httpError(400, 'Please attach at least one page.');
    if (files.length > storage.MAX_PAGES) throw httpError(400, `You can upload up to ${storage.MAX_PAGES} pages per entry.`);

    const inputMethod = req.body.inputMethod === 'tablet' ? 'tablet' : req.body.inputMethod === 'paper' ? 'paper' : null;
    if (!inputMethod) throw httpError(400, 'inputMethod must be "tablet" or "paper".');

    const validated = files.map((f) => ({ file: f, v: storage.validateFile(f) }));
    const bad = validated.find((x) => !x.v.ok);
    if (bad) throw httpError(400, bad.v.error);

    const total = files.reduce((a, f) => a + f.size, 0);
    if (total > storage.MAX_TOTAL_BYTES) throw httpError(413, 'These pages are too large together (max 18 MB). Try fewer pages or lower-resolution photos.');

    // Default date = the user's local "today" (sent by the client), else server today.
    const clientDate = cleanIsoDate(req.body.journalDate);
    const iso = clientDate || new Date().toISOString().slice(0, 10);

    const pages = [];
    for (let i = 0; i < validated.length; i++) {
      const { file, v } = validated[i];
      const fileId = await storage.savePage(file.buffer, { userId: req.userId, mimeType: v.mimeType });
      savedIds.push(fileId);
      pages.push({ fileId, mimeType: v.mimeType, size: file.size, order: i });
    }

    const entry = new DayFrameEntry({
      user: req.userId,
      inputMethod,
      status: 'uploaded',
      pages,
      journalDate: isoToJournalDate(iso),
      journalDateSource: req.body.journalDateSource === 'user' && clientDate ? 'user' : 'upload',
      structuredContent: emptyStructuredContent(),
    });
    entry.originalImageUrl = pageUrl(entry._id, 0);
    await entry.save();

    res.status(201).json({ entry: serialize(entry) });
  } catch (err) {
    if (savedIds.length) await storage.deletePages(savedIds.map((fileId) => ({ fileId })));
    next(err);
  }
}

// ─── Extraction ────────────────────────────────────────────────────────────────

// POST /api/dayframe/extract  { entryId, acknowledgeAiProcessing? }
async function extractEntry(req, res, next) {
  let entry;
  try {
    const { entryId, acknowledgeAiProcessing } = req.body || {};
    entry = await findOwned(req, entryId);
    if (entry.userVerified) throw httpError(409, 'This entry is already verified. Edit the text directly instead.');

    const user = await User.findById(req.userId).select('aiConsent');
    if (!user?.aiConsent?.dayFrameExtraction) {
      if (acknowledgeAiProcessing === true) {
        await User.updateOne({ _id: req.userId }, {
          $set: { 'aiConsent.dayFrameExtraction': true, 'aiConsent.dayFrameExtractionAcceptedAt': new Date() },
        });
      } else {
        return res.status(428).json({
          success: false,
          code: 'AI_CONSENT_REQUIRED',
          error: 'Handwriting recognition sends your page images to Google Gemini. Please review and accept the AI processing notice first.',
        });
      }
    }
    if (!getApiKeys().length) throw httpError(503, 'Handwriting recognition is not configured on the server. You can type your entry manually instead.');

    // Atomic claim — prevents two concurrent extractions on the same entry (recovers stale locks > 2 min)
    const isStaleLock = entry.status === 'extracting' && entry.updatedAt &&
      (Date.now() - new Date(entry.updatedAt).getTime()) >= 2 * 60 * 1000;
    const claimFilter = isStaleLock
      ? { _id: entry._id, user: req.userId, status: 'extracting', updatedAt: entry.updatedAt, userVerified: false }
      : { _id: entry._id, user: req.userId, status: { $ne: 'extracting' }, userVerified: false };
    const claimed = await DayFrameEntry.findOneAndUpdate(
      claimFilter,
      { $set: { status: 'extracting', extractionError: '' } },
      { new: true }
    );
    if (!claimed) throw httpError(409, 'Extraction is already in progress for this entry.');
    entry = claimed;

    const buffers = [];
    for (const p of [...entry.pages].sort((a, b) => a.order - b.order)) {
      buffers.push({ buffer: await storage.readPage(p.fileId, req.userId), mimeType: p.mimeType });
    }

    const result = await extractHandwriting(buffers);

    entry.extractedText = result.extractedText;
    entry.structuredContent = result.structuredContent;
    entry.originalExtraction = result.structuredContent;
    entry.extractionConfidence = result.extractionConfidence;
    entry.uncertainSegments = result.uncertainSegments;
    entry.extractionMeta = result.meta;
    entry.extractionMethod = 'ai';
    entry.extractionModel = result.model;
    entry.extractedAt = new Date();
    entry.status = 'extracted';
    if (result.structuredContent.date && entry.journalDateSource !== 'user') {
      entry.journalDate = isoToJournalDate(result.structuredContent.date);
      entry.journalDateSource = 'detected';
    }
    await entry.save();

    res.json({ entry: serialize(entry) });
  } catch (err) {
    if (entry && entry.status === 'extracting') {
      try {
        entry.status = 'extraction_failed';
        entry.extractionError = String(err.message || 'Extraction failed').slice(0, 500);
        await entry.save();
      } catch (saveErr) {
        logger.warn({ message: 'Failed to record extraction failure', error: saveErr.message });
      }
      logger.error({ message: 'DayFrame extraction failed', entryId: String(entry._id), error: err.message });
      return res.status(502).json({
        success: false,
        error: 'We couldn\'t read this page automatically right now. You can try again, or type your entry yourself.',
        entry: serialize(entry),
      });
    }
    next(err);
  }
}

// ─── Entries CRUD ──────────────────────────────────────────────────────────────

// GET /api/dayframe/entries?from=&to=&status=verified|draft&limit=&page=
async function listEntries(req, res, next) {
  try {
    const filter = { user: req.userId };
    const from = cleanIsoDate(req.query.from);
    const to = cleanIsoDate(req.query.to, new Date(Date.now() + 400 * 86400000));
    if (from || to) {
      filter.journalDate = {};
      if (from) filter.journalDate.$gte = new Date(`${from}T00:00:00.000Z`);
      if (to) filter.journalDate.$lte = new Date(`${to}T23:59:59.999Z`);
    }
    if (req.query.status === 'verified') filter.userVerified = true;
    if (req.query.status === 'draft') filter.userVerified = false;

    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 60));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const [docs, total] = await Promise.all([
      DayFrameEntry.find(filter)
        .select('-originalExtraction -extractedText -uncertainSegments')
        .sort({ journalDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      DayFrameEntry.countDocuments(filter),
    ]);
    res.json({ entries: docs.map((d) => serialize(d, { full: false })), total, page, limit });
  } catch (err) { next(err); }
}

// GET /api/dayframe/entries/:id
async function getEntry(req, res, next) {
  try {
    const entry = await findOwned(req, req.params.id);
    res.json({ entry: serialize(entry) });
  } catch (err) { next(err); }
}

// GET /api/dayframe/entries/:id/pages/:index   (authenticated image stream)
async function getPageImage(req, res, next) {
  try {
    const entry = await findOwned(req, req.params.id, 'pages user');
    const index = parseInt(req.params.index, 10);
    const page = entry.pages.find((p) => p.order === index);
    if (!page) throw httpError(404, 'Page not found.');
    const buffer = await storage.readPage(page.fileId, req.userId);
    res.set({
      'Content-Type': page.mimeType,
      'Content-Length': buffer.length,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="dayframe-page-${index + 1}${page.mimeType === 'application/pdf' ? '.pdf' : ''}"`,
    });
    res.send(buffer);
  } catch (err) { next(err); }
}

// PUT /api/dayframe/entries/:id  { structuredContent?, journalDate?, verify? }
async function updateEntry(req, res, next) {
  try {
    const entry = await findOwned(req, req.params.id);
    const extractingFresh = entry.status === 'extracting' && entry.updatedAt && (Date.now() - new Date(entry.updatedAt).getTime()) < 2 * 60 * 1000;
    if (extractingFresh) throw httpError(409, 'Please wait for extraction to finish.');
    const { structuredContent, journalDate, verify } = req.body || {};

    if (structuredContent !== undefined) {
      const normalized = normalizeStructuredContent(structuredContent);
      if (!entry.extractionMethod) entry.extractionMethod = 'manual';
      if (entry.status === 'uploaded' || entry.status === 'extraction_failed') entry.status = 'extracted';
      entry.structuredContent = normalized;
    }
    if (journalDate !== undefined) {
      const iso = cleanIsoDate(journalDate);
      if (!iso) throw httpError(400, 'Please choose a valid journal date (not in the future).');
      entry.journalDate = isoToJournalDate(iso);
      entry.journalDateSource = 'user';
      if (entry.structuredContent) entry.structuredContent = { ...entry.structuredContent, date: iso };
    }

    const willProcess = verify === true || (entry.userVerified && structuredContent !== undefined) || (entry.userVerified && journalDate !== undefined);
    if (willProcess) {
      const content = entry.structuredContent || {};
      if (isContentEmpty(content)) throw httpError(400, 'There is no text to save yet. Add or correct the text for at least one section.');
      entry.userVerified = true;
      entry.verifiedAt = entry.verifiedAt || new Date();
      entry.status = 'verified';
    }
    await entry.save();

    if (!willProcess) return res.json({ entry: serialize(entry) });

    const user = await User.findById(req.userId).select('aiConsent language supportPreferences');
    const result = await analysis.processVerifiedEntry(entry._id, user);
    res.json({ entry: serialize(result.entry), support: result.support, aiError: result.aiError });
  } catch (err) { next(err); }
}

// POST /api/dayframe/entries/:id/analyze  — retry AI insights for a verified entry
async function reanalyzeEntry(req, res, next) {
  try {
    const entry = await findOwned(req, req.params.id, '_id userVerified');
    if (!entry.userVerified) throw httpError(400, 'Please review and verify the entry before analysis.');
    const user = await User.findById(req.userId).select('aiConsent language supportPreferences');
    const result = await analysis.processVerifiedEntry(entry._id, user);
    res.json({ entry: serialize(result.entry), support: result.support, aiError: result.aiError });
  } catch (err) { next(err); }
}

// DELETE /api/dayframe/entries/:id — removes entry, its images, and its mirrored journal entry
async function deleteEntry(req, res, next) {
  try {
    const entry = await findOwned(req, req.params.id);
    await storage.deletePages(entry.pages);
    if (entry.linkedJournalEntry) {
      const linked = await JournalEntry.findOneAndDelete({
        _id: entry.linkedJournalEntry, user: req.userId, source: 'dayframe', dayFrameEntry: entry._id,
      });
      if (linked) {
        const ActionMemory = require('../models/ActionMemory');
        await ActionMemory.deleteMany({ user: req.userId, sourceType: 'JournalEntry', sourceId: linked._id });
      }
    }
    await DayFrameEntry.deleteOne({ _id: entry._id, user: req.userId });
    cache.invalidatePrefix(`reflection:${req.userId}`);
    cache.invalidatePrefix(`dayframe:${req.userId}`);
    res.json({ success: true });
  } catch (err) { next(err); }
}

// ─── Calendar ──────────────────────────────────────────────────────────────────

// GET /api/dayframe/calendar?year=&month=
async function getCalendar(req, res, next) {
  try {
    const now = new Date();
    const year = parseInt(req.query.year, 10) || now.getUTCFullYear();
    const month = parseInt(req.query.month, 10) || now.getUTCMonth() + 1;
    if (year < 2000 || year > 2100 || month < 1 || month > 12) throw httpError(400, 'Invalid year or month.');
    const { from, to } = monthRange(year, month);

    const docs = await DayFrameEntry.find({
      user: req.userId,
      journalDate: { $gte: new Date(`${from}T00:00:00Z`), $lte: new Date(`${to}T23:59:59Z`) },
    }).select('journalDate status userVerified inputMethod structuredContent aiAnalysis categories pages').sort({ journalDate: 1 });

    const days = {};
    for (const d of docs) {
      const o = d.toJSON();
      const iso = journalDateToIso(o.journalDate);
      if (!days[iso]) days[iso] = { date: iso, entries: [] };
      const c = o.structuredContent || {};
      days[iso].entries.push({
        _id: o._id,
        status: o.status,
        userVerified: o.userVerified,
        inputMethod: o.inputMethod,
        dayRating: c.dayRating ?? null,
        selfReportedOverall: c.emotionalCheckIn?.overall || '',
        highlightsPreview: (c.highlights || '').slice(0, 140),
        summary: o.aiAnalysis?.daily?.dailySummary || '',
        categories: o.categories || [],
        thumbnailUrl: o.pages?.length ? pageUrl(o._id, 0) : null,
      });
    }
    res.json({ year, month, days });
  } catch (err) { next(err); }
}

// ─── Analytics ─────────────────────────────────────────────────────────────────

function periodRange(period, anchorIso) {
  if (period === 'month') {
    const [y, m] = anchorIso.split('-').map(Number);
    return { ...monthRange(y, m), label: 'a month' };
  }
  const from = startOfWeek(anchorIso);
  return { from, to: addDays(from, 6), label: 'a week' };
}

// GET /api/dayframe/analytics?period=week|month&date=YYYY-MM-DD&timezone=&narrative=1
async function getAnalytics(req, res, next) {
  try {
    const period = req.query.period === 'month' ? 'month' : 'week';
    const anchor = cleanIsoDate(req.query.date) || todayInTimezone(req.query.timezone);
    const { from, to, label } = periodRange(period, anchor);

    const docs = await DayFrameEntry.find({
      user: req.userId,
      userVerified: true,
      journalDate: { $gte: new Date(`${from}T00:00:00Z`), $lte: new Date(`${to}T23:59:59Z`) },
    }).select('journalDate userVerified inputMethod structuredContent aiAnalysis categories updatedAt');
    const entries = docs.map((d) => d.toObject({ getters: true }));

    const aggregate = analysis.aggregateEntries(entries, { from, to });
    let narrative = null;
    let narrativeError = null;

    const wantsNarrative = req.query.narrative === '1' || req.query.narrative === 'true';
    if (wantsNarrative && entries.length) {
      const user = await User.findById(req.userId).select('aiConsent');
      if (user?.aiConsent?.dayFrameAnalysis === false) {
        narrativeError = 'AI analysis is turned off in your DayFrame settings.';
      } else if (!getApiKeys().length) {
        narrativeError = 'AI analysis is not configured on the server.';
      } else {
        const latest = Math.max(...entries.map((e) => new Date(e.updatedAt).getTime()));
        const key = `dayframe:${req.userId}:narrative:${period}:${from}:${entries.length}:${latest}`;
        narrative = cache.get(key);
        if (!narrative) {
          try {
            narrative = await analysis.generatePeriodNarrative(entries, { label });
            cache.set(key, narrative, 6 * 3600 * 1000);
          } catch (e) {
            narrativeError = 'Could not generate the AI overview right now.';
            logger.warn({ message: 'DayFrame narrative failed', error: e.message });
          }
        }
      }
    }

    res.json({
      period, from, to, ...aggregate, narrative, narrativeError,
      disclaimer: 'Insights are reflections on what you wrote, not a diagnosis.',
    });
  } catch (err) { next(err); }
}

// ─── Semantic search ───────────────────────────────────────────────────────────

function sectionSnippets(content, keys) {
  return keys
    .filter((k) => sectionHasContent(content, k) || (k === 'additionalText' && (content.additionalText || '').trim()))
    .map((k) => ({ section: k, label: SECTION_LABELS[k], text: sectionToText(content, k).slice(0, 600) }));
}

// POST /api/dayframe/search { query, timezone }
async function searchEntries(req, res, next) {
  try {
    const query = String(req.body?.query || '').trim().slice(0, 300);
    if (!query) throw httpError(400, 'Please type something to search for.');
    const parsed = parseSearchQuery(query, { timezone: req.body?.timezone });

    const filter = { user: req.userId, userVerified: true };
    if (parsed.dateRange) {
      filter.journalDate = {
        $gte: new Date(`${parsed.dateRange.from}T00:00:00Z`),
        $lte: new Date(`${parsed.dateRange.to}T23:59:59Z`),
      };
    }
    const docs = await DayFrameEntry.find(filter)
      .select('+embedding journalDate inputMethod structuredContent aiAnalysis categories pages userVerified')
      .sort({ journalDate: -1 })
      .limit(500);

    const allKeys = [...SECTIONS.map((s) => s.key), 'additionalText'];
    const focus = parsed.sections.length ? parsed.sections : null;

    let queryVec = null;
    if (!parsed.isBrowse && getApiKeys().length) {
      try { queryVec = await generateEmbedding(query); } catch { queryVec = null; }
    }

    const terms = parsed.residualTerms.length ? parsed.residualTerms : parsed.terms;
    const results = [];
    for (const d of docs) {
      const content = d.structuredContent || {};
      const searchKeys = focus || allKeys;
      if (focus && !focus.some((k) => sectionHasContent(content, k))) continue;

      const focusText = searchKeys.map((k) => sectionToText(content, k)).join('\n').toLowerCase();
      const fullText = allKeys.map((k) => sectionToText(content, k)).join('\n').toLowerCase();

      let keyword = 0;
      if (terms.length) {
        const hitsFocus = terms.filter((t) => focusText.includes(t)).length;
        const hitsFull = terms.filter((t) => fullText.includes(t)).length;
        keyword = Math.min(1, (hitsFocus / terms.length) * 0.8 + (hitsFull / terms.length) * 0.3);
        if (focusText.includes(query.toLowerCase())) keyword = 1;
      }
      const semantic = queryVec && Array.isArray(d.embedding) && d.embedding.length
        ? Math.max(0, cosineSimilarity(queryVec, d.embedding)) : 0;

      let score;
      if (parsed.isBrowse) score = 1;
      else if (queryVec) score = semantic * 0.6 + keyword * 0.4;
      else score = keyword;

      if (!parsed.isBrowse && score < (queryVec ? 0.42 : 0.15) && keyword === 0) continue;

      let snippetKeys = focus || allKeys.filter((k) => terms.some((t) => sectionToText(content, k).toLowerCase().includes(t)));
      if (!snippetKeys.length) snippetKeys = ['highlights', 'additionalText'];
      results.push({
        _id: d._id,
        journalDate: journalDateToIso(d.journalDate),
        inputMethod: d.inputMethod,
        score: Math.round(score * 1000) / 1000,
        summary: d.aiAnalysis?.daily?.dailySummary || '',
        categories: d.categories || [],
        thumbnailUrl: d.pages?.length ? pageUrl(d._id, 0) : null,
        matches: sectionSnippets(content, snippetKeys).slice(0, 4),
      });
    }

    if (parsed.isBrowse) results.sort((a, b) => a.journalDate.localeCompare(b.journalDate));
    else results.sort((a, b) => b.score - a.score);

    res.json({
      query,
      interpretation: {
        dateRange: parsed.dateRange,
        sections: parsed.sections.map((k) => SECTION_LABELS[k]),
        mode: parsed.isBrowse ? 'browse' : queryVec ? 'semantic' : 'keyword',
      },
      results: results.slice(0, 30),
      total: results.length,
    });
  } catch (err) { next(err); }
}

module.exports = {
  getSettings,
  updateSettings,
  uploadPages,
  extractEntry,
  listEntries,
  getEntry,
  getPageImage,
  updateEntry,
  reanalyzeEntry,
  deleteEntry,
  getCalendar,
  getAnalytics,
  searchEntries,
  _internal: { serialize, periodRange },
};
