const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getOverview, setUserSuspension } = require('../controllers/adminController');

const router = express.Router();
router.use(requireAuth, requireAdmin);
router.get('/overview', getOverview);
router.patch('/users/:id/suspension', setUserSuspension);

module.exports = router;
