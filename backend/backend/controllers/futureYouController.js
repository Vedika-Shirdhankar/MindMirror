// controllers/futureYouController.js — Future You & Thought Parking (/api/future-you).
// Thin HTTP layer; every call is scoped to req.userId inside the service.

const fy = require('../services/futureYouService');

const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { next(err); }
};

module.exports = {
  getCard: wrap(async (req, res) => res.json(await fy.getCard(req.userId))),
  recordChoice: wrap(async (req, res) => res.json(await fy.recordChoice(req.userId, req.body.choice))),

  getSettings: wrap(async (req, res) => res.json({ settings: fy.publicSettings(await fy.getSettings(req.userId)) })),
  updateSettings: wrap(async (req, res) => res.json({ settings: await fy.updateSettings(req.userId, req.body) })),

  getProof: wrap(async (req, res) => res.json(await fy.getProof(req.userId, { index: req.query.index }))),
  approveProof: wrap(async (req, res) => {
    await fy.approvePair(req.userId, req.body.before, req.body.after);
    res.json(await fy.getProof(req.userId, { index: req.body.index ?? 0 }));
  }),
  hideProof: wrap(async (req, res) => { await fy.hideMemory(req.userId, req.body.memoryId); res.json({ ok: true }); }),
  listHidden: wrap(async (req, res) => res.json({ items: await fy.listHidden(req.userId) })),
  unhideProof: wrap(async (req, res) => { await fy.unhideMemory(req.userId, req.params.memoryId); res.json({ ok: true }); }),

  parkThought: wrap(async (req, res) => {
    const r = await fy.parkThought(req.userId, req.body);
    res.status(r.needsSupport ? 200 : 201).json(r);
  }),
  listThoughts: wrap(async (req, res) => res.json(await fy.listThoughts(req.userId, req.query))),
  getThought: wrap(async (req, res) => res.json({ thought: await fy.getThought(req.userId, req.params.id) })),
  updateThought: wrap(async (req, res) => res.json(await fy.updateThought(req.userId, req.params.id, req.body))),
  releaseThought: wrap(async (req, res) => res.json({ thought: await fy.releaseThought(req.userId, req.params.id) })),
  deleteThought: wrap(async (req, res) => { await fy.deleteThought(req.userId, req.params.id); res.json({ ok: true }); }),

  startSession: wrap(async (req, res) => res.status(201).json({ session: await fy.startSession(req.userId, req.body) })),
  activeSession: wrap(async (req, res) => res.json(await fy.activeSession(req.userId))),
  endSession: wrap(async (req, res) => res.json({ session: await fy.endSession(req.userId, req.params.id, req.body) })),
  checkIn: wrap(async (req, res) => res.json(await fy.checkIn(req.userId, req.params.id, req.body))),

  notifications: wrap(async (req, res) => res.json(await fy.notifications(req.userId))),
  markNotificationsSeen: wrap(async (req, res) => { await fy.markNotificationsSeen(req.userId); res.json({ ok: true }); }),
};
