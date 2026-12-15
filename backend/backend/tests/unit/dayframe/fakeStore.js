// tests/unit/dayframe/fakeStore.js
// Minimal in-memory persistence for real Mongoose models, so tests exercise real schema
// getters/setters (encryption!) and real controller code without a MongoDB server.

const mongoose = require('mongoose');

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function eq(a, b) {
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  if (a != null && b != null && (typeof a === 'object' || typeof b === 'object')) return String(a) === String(b);
  return a === b;
}

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    const val = key === '_id' ? doc._id : getPath(doc, key) ?? doc.get?.(key);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
      return Object.entries(cond).every(([op, v]) => {
        switch (op) {
          case '$ne': return !eq(val, v);
          case '$in': return v.some((x) => eq(val, x));
          case '$gte': return new Date(val) >= new Date(v);
          case '$lte': return new Date(val) <= new Date(v);
          default: throw new Error(`fakeStore: unsupported operator ${op}`);
        }
      });
    }
    return eq(val, cond);
  });
}

class FakeQuery {
  constructor(exec) { this._exec = exec; this._sort = null; this._skip = 0; this._limit = 0; this._lean = false; }
  select() { return this; }
  populate() { return this; }
  lean() { this._lean = true; return this; }
  sort(s) { this._sort = s; return this; }
  skip(n) { this._skip = n; return this; }
  limit(n) { this._limit = n; return this; }
  async run() {
    let r = await this._exec();
    if (Array.isArray(r)) {
      if (this._sort) {
        const [[k, dir]] = Object.entries(this._sort);
        r = [...r].sort((a, b) => (a.get(k) > b.get(k) ? dir : a.get(k) < b.get(k) ? -dir : 0));
      }
      r = r.slice(this._skip, this._limit ? this._skip + this._limit : undefined);
      if (this._lean) r = r.map((d) => d.toObject({ getters: false }));
    } else if (r && this._lean) {
      r = r.toObject({ getters: false });
    }
    return r;
  }
  then(res, rej) { return this.run().then(res, rej); }
}

function applySet(doc, update = {}) {
  const set = update.$set || (Object.keys(update).some((k) => k.startsWith('$')) ? {} : update);
  for (const [k, v] of Object.entries(set)) doc.set(k, v);
}

/** Installs fake persistence on a model. Returns the backing Map (id → document). */
function installFake(Model) {
  const store = new Map();
  const spies = [];
  const spy = (obj, name, impl) => spies.push(jest.spyOn(obj, name).mockImplementation(impl));

  spy(Model.prototype, 'save', async function save() {
    const now = new Date();
    if (!this.createdAt && Model.schema.options.timestamps) this.createdAt = now;
    if (Model.schema.options.timestamps) this.updatedAt = now;
    const err = this.validateSync();
    if (err) throw err;
    store.set(String(this._id), this);
    return this;
  });
  const all = () => [...store.values()];
  spy(Model, 'find', (filter) => new FakeQuery(() => all().filter((d) => matches(d, filter))));
  spy(Model, 'findOne', (filter) => new FakeQuery(() => all().find((d) => matches(d, filter)) || null));
  spy(Model, 'findById', (id) => new FakeQuery(() => store.get(String(id)) || null));
  spy(Model, 'countDocuments', async (filter) => all().filter((d) => matches(d, filter)).length);
  spy(Model, 'create', async (data) => new Model(data).save());
  spy(Model, 'updateOne', async (filter, update) => {
    const d = all().find((x) => matches(x, filter));
    if (d) applySet(d, update);
    return { matchedCount: d ? 1 : 0 };
  });
  spy(Model, 'findOneAndUpdate', (filter, update) => new FakeQuery(async () => {
    const d = all().find((x) => matches(x, filter));
    if (!d) return null;
    applySet(d, update);
    return d;
  }));
  spy(Model, 'findOneAndDelete', (filter) => new FakeQuery(async () => {
    const d = all().find((x) => matches(x, filter));
    if (d) store.delete(String(d._id));
    return d || null;
  }));
  spy(Model, 'deleteOne', async (filter) => {
    const d = all().find((x) => matches(x, filter));
    if (d) store.delete(String(d._id));
    return { deletedCount: d ? 1 : 0 };
  });
  spy(Model, 'deleteMany', async (filter) => {
    const ds = all().filter((x) => matches(x, filter));
    ds.forEach((d) => store.delete(String(d._id)));
    return { deletedCount: ds.length };
  });

  store.restore = () => spies.forEach((s) => s.mockRestore());
  return store;
}

module.exports = { installFake, matches };
