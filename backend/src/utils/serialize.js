const { Types } = require('mongoose');
const HIDDEN = new Set(['__v', 'password_hash', 'reset_token_hash', 'reset_expires', 'api_key_hash']);
/** Turn Mongoose docs / lean objects into API JSON: ObjectId -> string, _id -> id, secrets removed. */
function serialize(v) {
  if (v == null) return v;
  if (Array.isArray(v)) return v.map(serialize);
  if (v instanceof Date) return v;
  if (v instanceof Types.ObjectId || v._bsontype === 'ObjectId' || v._bsontype === 'ObjectID') return String(v);
  if (typeof v.toObject === 'function') return serialize(v.toObject());
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (HIDDEN.has(k)) continue;
      out[k === '_id' ? 'id' : k] = serialize(x);
    }
    return out;
  }
  return v;
}
module.exports = { serialize };
