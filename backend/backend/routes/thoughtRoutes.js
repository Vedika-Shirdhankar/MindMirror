// routes/thoughtRoutes.js
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const {
  analyzeThought,
  reframeThought,
  reflectThought,
  releaseRegret,
  saveThought,
  getThoughtHistory,
  getThoughtEvolution,
  updateThought,
  deleteThought,
} = require('../controllers/thoughtController');

router.use(requireAuth);

router.post('/analyze', analyzeThought);
router.post('/reframe', reframeThought);
router.post('/reflect', reflectThought);
router.post('/release', releaseRegret);
router.post('/save', saveThought);
router.post('/', saveThought);
router.get('/history', getThoughtHistory);
router.get('/evolution', getThoughtEvolution);
router.patch('/:id', updateThought);
router.delete('/:id', deleteThought);

module.exports = router;
