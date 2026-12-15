// routes/futureYouRoutes.js — /api/future-you (Future You card, Thought Parking, focus sessions)
const express = require('express');
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const c = require('../controllers/futureYouController');

const router = express.Router();
router.use(requireAuth);

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const text = z.string().trim().min(1, 'Write the thought first').max(1000, 'Keep it under 1000 characters');

const returnFields = {
  returnMode: z.enum(['after_session', 'time', 'after_event']),
  returnAt: z.string().datetime({ offset: true }).optional(),
  eventDate: ISO.optional(),
  eventLabel: z.string().trim().max(80).optional(),
};
const needsReturnDetails = (o) => (o.returnMode !== 'time' || o.returnAt) && (o.returnMode !== 'after_event' || o.eventDate);
const RETURN_MSG = { message: 'Pick when it should come back', path: ['returnMode'] };

const schemas = {
  idParam: z.object({ id: objectId }),
  memParam: z.object({ memoryId: objectId }),
  choice: z.object({ choice: z.enum(['park', 'stay', 'not_now', 'not_happening', 'start']) }),
  settings: z.object({
    tone: z.enum(['gentle', 'direct', 'blunt']).optional(),
    goal: z.object({ label: z.string().trim().max(80).optional(), date: z.union([ISO, z.literal('')]).optional() }).optional(),
    timezone: z.string().max(64).optional(),
    quietStart: HHMM.optional(),
    quietEnd: HHMM.optional(),
    useProof: z.boolean().optional(),
    showFutureSelf: z.boolean().optional(),
  }).refine((o) => Object.keys(o).length > 0, 'Nothing to update'),
  proofQuery: z.object({ index: z.coerce.number().int().min(0).max(1000).default(0) }),
  approve: z.object({ before: objectId, after: objectId, index: z.number().int().min(0).max(1000).optional() }),
  hide: z.object({ memoryId: objectId }),
  park: z.object({
    text, ...returnFields,
    origin: z.enum(['future_you', 'manual', 'session_setup']).optional(),
    acknowledgedSupport: z.boolean().optional(),
  }).refine(needsReturnDetails, RETURN_MSG),
  listQuery: z.object({
    status: z.enum(['waiting', 'back', 'released']).default('waiting'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
  update: z.object({
    text: text.optional(),
    returnMode: returnFields.returnMode.optional(),
    returnAt: returnFields.returnAt, eventDate: returnFields.eventDate, eventLabel: returnFields.eventLabel,
    acknowledgedSupport: z.boolean().optional(),
  }).refine((o) => o.text !== undefined || o.returnMode !== undefined, 'Nothing to update')
    .refine((o) => !o.returnMode || needsReturnDetails(o), RETURN_MSG),
  start: z.object({
    goalLabel: z.string().trim().max(80).optional().default(''),
    minutes: z.number().int().min(5).max(120),
    parkedThoughtId: objectId.optional(),
  }),
  end: z.object({ reason: z.enum(['completed', 'stopped']) }),
  checkIn: z.object({
    outcome: z.enum(['did_it', 'some', 'not_today']),
    note: z.string().trim().max(500).optional().default(''),
    keepAsWin: z.boolean().optional().default(false),
  }),
};

router.get('/card', c.getCard);
router.post('/choice', validate(schemas.choice), c.recordChoice);

router.get('/settings', c.getSettings);
router.put('/settings', validate(schemas.settings), c.updateSettings);

router.get('/proof', validate(schemas.proofQuery, 'query'), c.getProof);
router.post('/proof/approve', validate(schemas.approve), c.approveProof);
router.post('/proof/hide', validate(schemas.hide), c.hideProof);
router.get('/proof/hidden', c.listHidden);
router.delete('/proof/hidden/:memoryId', validate(schemas.memParam, 'params'), c.unhideProof);

router.get('/parked', validate(schemas.listQuery, 'query'), c.listThoughts);
router.post('/parked', validate(schemas.park), c.parkThought);
router.get('/parked/:id', validate(schemas.idParam, 'params'), c.getThought);
router.patch('/parked/:id', validate(schemas.idParam, 'params'), validate(schemas.update), c.updateThought);
router.post('/parked/:id/release', validate(schemas.idParam, 'params'), c.releaseThought);
router.delete('/parked/:id', validate(schemas.idParam, 'params'), c.deleteThought);

router.post('/sessions', validate(schemas.start), c.startSession);
router.get('/sessions/active', c.activeSession);
router.post('/sessions/:id/end', validate(schemas.idParam, 'params'), validate(schemas.end), c.endSession);
router.post('/sessions/:id/checkin', validate(schemas.idParam, 'params'), validate(schemas.checkIn), c.checkIn);

router.get('/notifications', c.notifications);
router.post('/notifications/seen', c.markNotificationsSeen);

module.exports = router;
module.exports.schemas = schemas;
