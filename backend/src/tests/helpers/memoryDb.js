/**
 * In-memory stand-in for MongoDB, for tests only. It patches the REAL Mongoose models (so schema validation, casting
 * and defaults still apply) and implements just the query features this app uses. It does not prove that queries or
 * indexes behave the same on a real MongoDB server; run the app against MongoDB for that.
 */
const M = require('../../models');
const { mongoose } = M;

const stores = new Map();
const isId = (v) => v instanceof mongoose.Types.ObjectId;
const norm = (v) => (isId(v) ? String(v) : v instanceof Date ? v.getTime() : v);
const same = (a, b) => (a == null && b == null) || (a != null && b != null && String(norm(a)) === String(norm(b)));
const get = (o, path) => path.split('.').reduce((x, k) => (Array.isArray(x) && !/^\d+$/.test(k) ? x.map((e) => e?.[k]) : x?.[k]), o);
const plainObject = (v) => v && typeof v === 'object' && !isId(v) && !(v instanceof Date) && !(v instanceof RegExp) && !Array.isArray(v);

function cmp(value, cond) {
  const many = Array.isArray(value) ? value : [value];
  if (cond instanceof RegExp) return many.some((x) => cond.test(String(x ?? '')));
  if (plainObject(cond) && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      const list = () => arg.some((a) => many.some((x) => same(x, a)));
      if (op === '$in') return list();
      if (op === '$nin') return !list();
      if (op === '$ne') return !many.some((x) => same(x, arg));
      if (op === '$exists') return (value !== undefined) === arg;
      if (op === '$type') return isId(value);
      if (op === '$elemMatch') return many.some((x) => match(x, arg));
      const test = { $gt: (a, b) => a > b, $gte: (a, b) => a >= b, $lt: (a, b) => a < b, $lte: (a, b) => a <= b }[op];
      if (!test) throw new Error(`memoryDb: unsupported operator ${op}`);
      return value != null && test(norm(value), norm(typeof value.getTime === 'function' ? new Date(arg) : arg));
    });
  }
  return cond == null ? many.some((x) => x == null) : many.some((x) => same(x, cond));
}
const match = (doc, q = {}) => Object.entries(q).every(([k, c]) => (k === '$or' ? c.some((x) => match(doc, x)) : cmp(get(doc, k), c)));

function setPath(o, path, v) {
  const keys = path.split('.'); const last = keys.pop();
  const target = keys.reduce((x, k) => { x[k] = x[k] ?? {}; return x[k]; }, o);
  if (v === undefined) delete target[last]; else target[last] = v;
}
function applyUpdate(doc, update, q) {
  const ops = Object.keys(update).some((k) => k.startsWith('$')) ? update : { $set: update };
  const positional = (path) => {
    if (!path.includes('.$.')) return path;
    const [arr] = path.split('.$.');
    const cond = q[arr]?.$elemMatch || {};
    return path.replace('$', String(doc[arr].findIndex((e) => match(e, cond))));
  };
  for (const [path, v] of Object.entries(ops.$set || {})) if (v !== undefined) setPath(doc, positional(path), v);
  for (const path of Object.keys(ops.$unset || {})) setPath(doc, path, undefined);
  for (const [path, v] of Object.entries(ops.$inc || {})) setPath(doc, path, (get(doc, path) || 0) + v);
  for (const [path, v] of Object.entries(ops.$addToSet || {})) { const a = get(doc, path) || []; if (!a.includes(v)) a.push(v); setPath(doc, path, a); }
}

function install() {
  for (const Model of Object.values(M.models)) {
    const rows = [];
    stores.set(Model.modelName, rows);
    const uniques = [
      ...Object.entries(Model.schema.paths).filter(([, p]) => p.options.unique).map(([k]) => ({ keys: [k] })),
      ...Model.schema.indexes().filter(([, o]) => o.unique).map(([k, o]) => ({ keys: Object.keys(k), partial: o.partialFilterExpression })),
    ];
    const cast = (raw) => {
      const d = new Model(raw);
      const err = d.validateSync(); if (err) throw err;
      return d.toObject({ depopulate: true });
    };
    const checkUnique = (doc) => {
      for (const u of uniques) {
        if (u.partial && !match(doc, u.partial)) continue;
        if (rows.some((r) => !same(r._id, doc._id) && u.keys.every((k) => doc[k] != null && same(r[k], doc[k])))) {
          throw Object.assign(new Error('duplicate key'), { code: 11000, keyPattern: Object.fromEntries(u.keys.map((k) => [k, 1])) });
        }
      }
    };
    const insert = (data) => {
      const now = new Date();
      const doc = cast({ ...data });
      if (Model.schema.options.timestamps) { doc.created_at = data.created_at || now; doc.updated_at = now; }
      checkUnique(doc);
      rows.push(doc);
      return doc;
    };
    const update = (row, u, q) => {
      const next = structuredCopy(row);
      applyUpdate(next, u, q);
      const out = { ...cast(next), created_at: row.created_at, updated_at: new Date() };
      checkUnique(out);
      rows[rows.indexOf(row)] = out;
      return out;
    };
    const hydrate = (row) => {
      if (!row) return null;
      const d = Model.hydrate(structuredCopy(row));
      d.save = async () => { const i = rows.findIndex((r) => same(r._id, d._id)); rows[i] = { ...d.toObject(), created_at: rows[i].created_at, updated_at: new Date() }; return d; };
      return d;
    };
    const query = (run, many) => {
      const state = { sort: null, skip: 0, limit: null, lean: false };
      const q = {
        sort: (s) => { state.sort = s; return q; }, skip: (n) => { state.skip = n; return q; }, limit: (n) => { state.limit = n; return q; },
        select: () => q, populate: () => q, lean: () => { state.lean = true; return q; },
        then: (ok, bad) => new Promise((resolve) => {
          let out = run(state);
          const wrap = (r) => (r == null ? null : state.lean ? structuredCopy(r) : hydrate(r));
          resolve(many ? out.map(wrap) : wrap(out));
        }).then(ok, bad),
        catch: (f) => q.then(undefined, f),
      };
      return q;
    };
    const select = (filter, state) => {
      let out = rows.filter((r) => match(r, filter));
      if (state.sort) out.sort((a, b) => { for (const [k, d] of Object.entries(state.sort)) { const x = norm(get(a, k)), y = norm(get(b, k)); if (x !== y) return ((x ?? 0) > (y ?? 0) ? 1 : -1) * d; } return 0; });
      out = out.slice(state.skip);
      return state.limit ? out.slice(0, state.limit) : out;
    };
    const oneAndUpdate = (filter, u, opts = {}) => query((s) => {
      const row = select(filter, { ...s, limit: 1 })[0];
      if (!row) return null;
      const next = update(row, u, filter);
      return opts.new ? next : row;
    });
    const oneAndDelete = (filter) => query(() => { const row = rows.find((r) => match(r, filter)); if (row) rows.splice(rows.indexOf(row), 1); return row || null; });
    Object.assign(Model, {
      find: (f = {}) => query((s) => select(f, s), true),
      findOne: (f = {}) => query((s) => select(f, { ...s, limit: 1 })[0] || null),
      findById: (id) => query(() => rows.find((r) => same(r._id, id)) || null),
      findOneAndUpdate: oneAndUpdate,
      findByIdAndUpdate: (id, u, o) => oneAndUpdate({ _id: id }, u, o),
      findOneAndDelete: oneAndDelete,
      findByIdAndDelete: (id) => oneAndDelete({ _id: id }),
      create: async (d) => hydrate(insert(d)),
      insertMany: async (list) => list.map((d) => hydrate(insert(d))),
      updateOne: async (f, u, o = {}) => {
        const row = rows.find((r) => match(r, f));
        if (row) update(row, u, f); else if (o.upsert) insert({ ...f, ...(u.$set || u) });
        return { modifiedCount: row ? 1 : 0 };
      },
      updateMany: async (f, u) => { const hit = rows.filter((r) => match(r, f)); hit.forEach((r) => update(r, u, f)); return { modifiedCount: hit.length }; },
      deleteOne: async (f) => { const i = rows.findIndex((r) => match(r, f)); if (i > -1) rows.splice(i, 1); return { deletedCount: i > -1 ? 1 : 0 }; },
      deleteMany: async (f) => { let n = 0; for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], f)) { rows.splice(i, 1); n++; } return { deletedCount: n }; },
      countDocuments: async (f = {}) => rows.filter((r) => match(r, f)).length,
      exists: async (f) => { const r = rows.find((x) => match(x, f)); return r ? { _id: r._id } : null; },
      bulkWrite: async (list) => { for (const { updateOne: o } of list) await Model.updateOne(o.filter, o.update, o); return {}; },
      aggregate: () => query(() => [], true).lean(), // reporting pipelines are not emulated
      createCollection: async () => {}, syncIndexes: async () => {},
    });
  }
  mongoose.connect = async () => {};
  mongoose.disconnect = async () => {};
}
/** Deep copy that keeps ObjectIds and Dates. */
function structuredCopy(v) {
  if (Array.isArray(v)) return v.map(structuredCopy);
  if (v instanceof Date) return new Date(v);
  if (!plainObject(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structuredCopy(x)]));
}
module.exports = { install, stores };
