// routes/memoryRoutes.js — /api/memory (Memory Intelligence)
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const c = require('../controllers/memoryController');

const router = express.Router();
router.use(requireAuth);

const SOURCE = z.enum(['journal', 'dayframe', 'video', 'studio']);
const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const page = z.coerce.number().int().min(1).max(10000).default(1);
const ref = z.object({ sourceType: SOURCE, sourceId: objectId });
// Moods exactly as the user can set them: DayFrame day rating (1-5) and Journal Studio's mood words.
const STUDIO_MOOD = z.enum(['happy', 'peaceful', 'grateful', 'excited', 'sad', 'anxious', 'overwhelmed', 'angry', 'hopeful', 'numb']);
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const schemas = {
  list: z.object({ from: ISO.optional(), to: ISO.optional(), sourceType: SOURCE.optional(), page, limit: z.coerce.number().int().min(1).max(50).default(20),
    noAi: z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true'),
    rating: z.coerce.number().int().min(1).max(5).optional(), mood: STUDIO_MOOD.optional() })
    .refine((q) => !(q.rating && q.mood), { message: 'Filter by a day rating or a mood word, not both', path: ['mood'] }),
  itemParams: z.object({ sourceType: SOURCE, sourceId: objectId }),
  connQuery: z.object({ explain: z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true') }),
  range: z.object({ from: ISO.optional(), to: ISO.optional() }),
  ask: z.object({
    question: z.string().trim().min(2, 'Ask a question').max(500),
    timezone: z.string().max(64).optional(),
    history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(12).optional().default([]),
  }),
  reflection: z.object({ period: z.enum(['day', 'week', 'month', 'year']).default('week'), date: ISO.optional(), timezone: z.string().max(64).optional(),
    noAi: z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true') }),
  chapterCreate: z.object({
    title: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).optional().default(''),
    color: colour.optional(),
    origin: z.enum(['manual', 'suggested']).optional(),
    memories: z.array(ref).max(200).optional().default([]),
  }),
  chapterUpdate: z.object({ title: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(500).optional(), color: colour.optional() })
    .refine((o) => Object.keys(o).length > 0, 'Nothing to update'),
  chapterMemories: z.object({ add: z.array(ref).max(200).optional(), remove: z.array(ref).max(200).optional() }),
  chapterPage: z.object({ page, limit: z.coerce.number().int().min(1).max(100).default(50) }),
  graph: z.object({ from: ISO.optional(), to: ISO.optional(), category: z.string().max(40).optional(), sourceType: SOURCE.optional(), limit: z.coerce.number().int().min(5).max(80).default(60) }),
  tz: z.object({ timezone: z.string().max(64).optional() }),
};

// The agent and AI narratives are the costly calls — limit per user.
const aiLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  keyGenerator: (req) => `memory-ai:${req.userId}`,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: { success: false, error: 'You have asked a lot in a short time. Please wait a few minutes and try again.' },
});

router.post('/sync', c.sync);
router.get('/items', validate(schemas.list, 'query'), c.listItems);
router.get('/items/:sourceType/:sourceId', validate(schemas.itemParams, 'params'), c.getItem);
router.get('/items/:sourceType/:sourceId/connections', validate(schemas.itemParams, 'params'), validate(schemas.connQuery, 'query'), c.getConnections);
router.get('/threads', validate(schemas.range, 'query'), c.getThreads);

router.post('/ask', aiLimiter, validate(schemas.ask), c.ask);

router.get('/reflections', validate(schemas.reflection, 'query'), c.getReflection);
router.post('/reflections/generate', aiLimiter, validate(schemas.reflection), c.getReflection);

router.get('/chapters', c.listChapters);
router.post('/chapters', validate(schemas.chapterCreate), c.createChapter);
router.get('/chapters/suggestions', c.chapterSuggestions);
router.get('/chapters/:id', validate(schemas.chapterPage, 'query'), c.getChapter);
router.put('/chapters/:id', validate(schemas.chapterUpdate), c.updateChapter);
router.post('/chapters/:id/memories', validate(schemas.chapterMemories), c.updateChapterMemories);
router.delete('/chapters/:id', c.deleteChapter);

router.get('/graph', validate(schemas.graph, 'query'), c.getGraph);
router.get('/numbers', validate(schemas.tz, 'query'), c.getNumbers);

module.exports = router;
