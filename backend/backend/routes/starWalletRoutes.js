const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { summary, dailyCheckIn, referral, rewardProfile } = require('../controllers/starWalletController');
router.use(requireAuth);
router.get('/', summary);
router.post('/check-in', dailyCheckIn);
router.get('/referral', referral);
router.post('/profile-complete', rewardProfile);
module.exports = router;
