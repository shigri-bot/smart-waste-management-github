const { RefreshToken, User } = require('../models');
const cfg = require('../config/env');
const { randomKey, sha256 } = require('../utils/crypto');
const { signToken } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');

const expiry = () => new Date(Date.now() + cfg.refreshDays * 86400_000);

/** Issue an access token + a new refresh token for a user. */
async function issue(user, userAgent) {
  const refresh = randomKey(40);
  await RefreshToken.create({ user_id: user.id || user._id, token_hash: sha256(refresh), expires_at: expiry(), user_agent: (userAgent || '').slice(0, 200) });
  return { token: signToken({ id: String(user.id || user._id), role: user.role }), refresh_token: refresh };
}

/**
 * Rotate: the presented refresh token is revoked and a new pair is returned.
 * Presenting an already-used token means it may have been stolen, so every session of that user is revoked (reuse detection).
 */
async function rotate(presented, userAgent) {
  const row = await RefreshToken.findOne({ token_hash: sha256(String(presented || '')) });
  if (!row) throw new HttpError(401, 'Session expired. Please sign in again.');
  if (row.revoked_at) { await revokeAll(row.user_id); throw new HttpError(401, 'Session no longer valid. Please sign in again.'); }
  if (row.expires_at < new Date()) throw new HttpError(401, 'Session expired. Please sign in again.');
  const user = await User.findById(row.user_id).lean();
  if (!user || !user.is_active || user.approval_status !== 'approved') { await revokeAll(row.user_id); throw new HttpError(401, 'Account disabled or not found'); }
  const next = await issue(user, userAgent);
  row.revoked_at = new Date(); row.replaced_by = sha256(next.refresh_token).slice(0, 12);
  await row.save();
  return { ...next, user };
}
const revoke = (presented) => RefreshToken.updateOne({ token_hash: sha256(String(presented || '')), revoked_at: null }, { revoked_at: new Date() });
const revokeAll = (userId) => RefreshToken.updateMany({ user_id: userId, revoked_at: null }, { revoked_at: new Date() });
module.exports = { issue, rotate, revoke, revokeAll };
