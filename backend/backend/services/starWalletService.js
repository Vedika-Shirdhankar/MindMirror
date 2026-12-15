const crypto = require('crypto');
const User = require('../models/User');
const StarTransaction = require('../models/StarTransaction');
const COSTS = require('../config/starCosts');

const dateInTimezone = (timezone = 'UTC') => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const previousDate = date => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const referralCode = () => crypto.randomBytes(5).toString('hex').toUpperCase();

async function ensureWallet(userId) {
  let user = await User.findById(userId);
  if (!user) throw new Error('User not found');
  if (!user.stars?.referralCode) {
    user.stars = { ...(user.stars?.toObject?.() || user.stars || {}), balance: user.stars?.balance ?? 20, totalEarned: user.stars?.totalEarned ?? 20, totalConsumed: user.stars?.totalConsumed ?? 0, referralCode: referralCode() };
    await user.save();
  }
  return user;
}

async function reserve(userId, feature, idempotencyKey) {
  const cost = COSTS[feature];
  if (!cost) throw new Error(`Unknown star feature: ${feature}`);
  // Backfill existing accounts lazily before their first charged action.
  await ensureWallet(userId);
  const key = idempotencyKey || crypto.randomUUID();
  const existing = await StarTransaction.findOne({ user: userId, idempotencyKey: key });
  if (existing) return { transaction: existing, idempotent: true, cost };
  const user = await User.findOneAndUpdate({ _id: userId, 'stars.balance': { $gte: cost } }, { $inc: { 'stars.balance': -cost, 'stars.totalConsumed': cost } }, { new: true });
  if (!user) { const balance = (await ensureWallet(userId)).stars.balance; const err = new Error('INSUFFICIENT_STARS'); err.balance = balance; err.required = cost; throw err; }
  try {
    const transaction = await StarTransaction.create({ user: userId, kind: 'spend', activity: `AI ${feature}`, feature, amount: cost, status: 'reserved', idempotencyKey: key });
    return { transaction, idempotent: false, cost };
  } catch (error) {
    await User.updateOne({ _id: userId }, { $inc: { 'stars.balance': cost, 'stars.totalConsumed': -cost } });
    throw error;
  }
}
async function settle(transactionId) { return StarTransaction.findByIdAndUpdate(transactionId, { status: 'completed' }, { new: true }); }
async function refund(transactionId, reason = 'AI request failed') {
  const tx = await StarTransaction.findOneAndUpdate(
    { _id: transactionId, status: 'reserved' },
    { status: 'refunded', kind: 'refund', activity: 'AI request refund', metadata: { reason } },
    { new: true }
  );
  if (tx) await User.updateOne({ _id: tx.user }, { $inc: { 'stars.balance': tx.amount, 'stars.totalConsumed': -tx.amount } });
  return tx;
}
async function reward(userId, activity, amount, field) {
  const filter = { _id: userId }; if (field) filter[`stars.${field}`] = { $ne: true };
  const update = { $inc: { 'stars.balance': amount, 'stars.totalEarned': amount } }; if (field) update.$set = { [`stars.${field}`]: true };
  const user = await User.findOneAndUpdate(filter, update, { new: true });
  if (!user) return null;
  return StarTransaction.create({ user: userId, kind: 'earn', activity, amount, status: 'completed' });
}
async function checkIn(userId, timezone) {
  const user = await ensureWallet(userId); const zone = timezone || user.stars.timezone || 'UTC'; const today = dateInTimezone(zone);
  if (user.stars.lastCheckInDate === today) { const err = new Error('ALREADY_CHECKED_IN'); throw err; }
  const streak = user.stars.lastCheckInDate === previousDate(today) ? user.stars.streak + 1 : 1;
  const bonus = streak === 7 ? 5 : 0; const earned = 1 + bonus;
  const updated = await User.findOneAndUpdate({ _id: userId, 'stars.lastCheckInDate': { $ne: today } }, { $set: { 'stars.lastCheckInDate': today, 'stars.streak': streak, 'stars.timezone': zone }, $inc: { 'stars.balance': earned, 'stars.totalEarned': earned } }, { new: true });
  if (!updated) { const err = new Error('ALREADY_CHECKED_IN'); throw err; }
  await StarTransaction.create({ user: userId, kind: 'earn', activity: 'Daily check-in', amount: 1 });
  if (bonus) await StarTransaction.create({ user: userId, kind: 'earn', activity: 'Seven-day login streak', amount: bonus });
  return { user: updated, earned, streak };
}
module.exports = { COSTS, ensureWallet, reserve, settle, refund, reward, checkIn, referralCode };
