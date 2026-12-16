// JWT settings. There is no fixed fallback secret: a secret that is published in the code would let
// anyone forge a login token for any user.
//   - production: JWT_SECRET must be set, or the server refuses to start.
//   - development/tests: if it is missing, a random secret is made for this run only
//     (everyone is logged out when the server restarts) and a warning is printed.
const crypto = require('crypto');

function resolveSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is not set. Refusing to start without it in production.');
  }
  console.warn('[SECURITY] JWT_SECRET is not set — using a random secret for this run only. ' +
    'Set JWT_SECRET in backend/backend/.env to stay logged in across restarts.');
  return crypto.randomBytes(48).toString('hex');
}

module.exports = {
  secret: resolveSecret(),
  expiresIn: process.env.JWT_EXPIRES_IN || '30d'
};
