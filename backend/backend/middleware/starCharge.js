const { reserve, settle, refund } = require('../services/starWalletService');
module.exports = (feature, options = {}) => async (req, res, next) => {
  try {
    const result = await reserve(req.userId, feature, req.get('Idempotency-Key'));
    req.starTransaction = result.transaction;
    let done = false, aiError = false;
    const originalJson = res.json.bind(res);
    res.json = body => { aiError = Boolean(body?.aiError); return originalJson(body); };
    res.on('finish', async () => {
      if (done || result.idempotent || options.defer) return;
      done = true;
      const shouldRefund = res.statusCode >= 400 || (aiError && options.refundOnAiError !== false);
      if (shouldRefund) await refund(result.transaction._id, aiError ? 'AI processing failed' : `HTTP ${res.statusCode}`);
      else await settle(result.transaction._id);
    });
    next();
  } catch (error) {
    if (error.message === 'INSUFFICIENT_STARS') return res.status(402).json({ error: 'Not enough stars for this AI action.', code: 'INSUFFICIENT_STARS', balance: error.balance, required: error.required, needed: error.required - error.balance });
    next(error);
  }
};
