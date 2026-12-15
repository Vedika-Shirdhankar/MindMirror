// routes/dayframeRoutes.js
const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { pageUploader, MAX_PAGES } = require('../services/dayframeStorageService');
const c = require('../controllers/dayframeController');

router.use(requireAuth); // every DayFrame route requires login; handlers also scope by req.userId

// Handwriting recognition is the expensive call — limit per user.
const extractLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => `dayframe-extract:${req.userId}`,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: { success: false, error: 'You have reached the hourly limit for handwriting recognition. Please try again a little later.' },
});

// Multer wrapper with DayFrame-specific error messages.
function receivePages(req, res, next) {
  pageUploader.array('pages', MAX_PAGES)(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, error: 'Each page must be 10 MB or smaller.' });
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ success: false, error: `You can upload up to ${MAX_PAGES} pages per entry.` });
    }
    return res.status(err.status || 400).json({ success: false, error: err.message || 'Upload failed.' });
  });
}

router.get('/settings', c.getSettings);
router.put('/settings', c.updateSettings);

router.post('/upload', receivePages, c.uploadPages);
router.post('/extract', extractLimiter, c.extractEntry);
router.post('/search', c.searchEntries);

router.get('/entries', c.listEntries);
router.get('/entries/:id', c.getEntry);
router.get('/entries/:id/pages/:index', c.getPageImage);
router.put('/entries/:id', c.updateEntry);
router.post('/entries/:id/analyze', c.reanalyzeEntry);
router.delete('/entries/:id', c.deleteEntry);

router.get('/analytics', c.getAnalytics);
router.get('/calendar', c.getCalendar);

module.exports = router;
