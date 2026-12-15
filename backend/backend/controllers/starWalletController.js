const User = require('../models/User');
const StarTransaction = require('../models/StarTransaction');
const { ensureWallet, checkIn, reward } = require('../services/starWalletService');

async function summary(req, res, next) {
  try {
    const user = await ensureWallet(req.userId);
    const transactions = await StarTransaction.find({ user: req.userId }).sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 100, 200)).lean();
    const referrals = await User.countDocuments({ 'stars.referredBy': req.userId });
    const walletData = typeof user.stars?.toObject === 'function' ? user.stars.toObject() : (user.stars || {});
    res.json({ wallet: { ...walletData, referralCount: referrals }, transactions });
  } catch (e) { next(e); }
}
async function dailyCheckIn(req, res, next) {
  try { const result = await checkIn(req.userId, req.body.timezone); res.json({ success: true, earned: result.earned, streak: result.streak, wallet: result.user.stars }); }
  catch (e) { if (e.message === 'ALREADY_CHECKED_IN') return res.status(409).json({ error: 'Today’s daily reward has already been claimed.', code: e.message }); next(e); }
}
async function referral(req, res, next) {
  try { const user = await ensureWallet(req.userId); const origin = process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`; res.json({ code: user.stars.referralCode, link: `${origin}/signup?ref=${user.stars.referralCode}` }); }
  catch (e) { next(e); }
}
async function rewardProfile(req, res, next) { try { await reward(req.userId, 'Complete profile', 3, 'profileRewarded'); res.json({ success: true }); } catch (e) { next(e); } }
module.exports = { summary, dailyCheckIn, referral, rewardProfile };
