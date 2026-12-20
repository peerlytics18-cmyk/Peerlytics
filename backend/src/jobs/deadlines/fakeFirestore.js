// In-memory stand-in for the firebase-admin Firestore subset the deadline job uses. Unit tests
// only; deadlines.emulator.itest.js runs the same job against the real emulator.

function setPath(obj, dotted, value) {
  const keys = dotted.split('.');
  let cur = obj;
  for (const k of keys.slice(0, -1)) {
    cur[k] = cur[k] && typeof cur[k] === 'object' ? { ...cur[k] } : {};
    cur = cur[k];
  }
  cur[keys.at(-1)] = value;
}

const isMap = (v) => v != null && Object.getPrototypeOf(v) === Object.prototype;

/** What set() stores: FieldValue.increment is added up, and maps inside a merge are merged. */
function merged(prev, data) {
  const out = { ...prev };
  for (const [k, v] of Object.entries(data)) {
    if (v?.constructor?.name === 'NumericIncrementTransform') out[k] = (prev[k] || 0) + v.operand;
    else out[k] = isMap(v) ? merged(prev[k] || {}, v) : structuredClone(v);
  }
  return out;
}

// Dates and Firestore Timestamps compare as milliseconds.
const ms = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : v instanceof Date ? v.getTime() : v);
const OPS = { 'array-contains': (a, b) => Array.isArray(a) && a.includes(b), '==': (a, b) => a === b, in: (a, b) => Array.isArray(b) && b.includes(a), '<=': (a, b) => a != null && a <= b, '>': (a, b) => a != null && a > b };

export function fakeFirestore(seed = {}) {
  const store = new Map(); // 'groups/g1/files/f1' -> data
  for (const [path, data] of Object.entries(seed)) store.set(path, structuredClone(data));
  let autoId = 0;

  const snapshot = (path) => ({
    id: path.split('/').at(-1),
    ref: docRef(path),
    exists: store.has(path),
    data: () => (store.has(path) ? structuredClone(store.get(path)) : undefined),
    get: (field) => store.get(path)?.[field],
  });

  const docRef = (path) => ({
    path,
    id: path.split('/').at(-1),
    collection: (name) => collectionRef(`${path}/${name}`),
    async get() {
      return snapshot(path);
    },
    async set(data, opts) {
      store.set(path, merged((opts?.merge && store.get(path)) || {}, data));
    },
    async create(data) {
      if (store.has(path)) throw Object.assign(new Error(`Already exists: ${path}`), { code: 6 });
      store.set(path, structuredClone(data));
    },
    async delete() {
      store.delete(path);
    },
    async update(data) {
      if (!store.has(path)) throw Object.assign(new Error(`No document to update: ${path}`), { code: 5 });
      const next = structuredClone(store.get(path));
      for (const [k, v] of Object.entries(data)) {
        const before = k.split('.').reduce((o, key) => o?.[key], next);
        setPath(next, k, v?.constructor?.name === 'NumericIncrementTransform' ? (before || 0) + v.operand : structuredClone(v));
      }
      store.set(path, next);
    },
  });

  const isDirectChild = (path, col) =>
    path.startsWith(`${col}/`) && !path.slice(col.length + 1).includes('/');

  const collectionRef = (col, filters = [], order = null) => ({
    // doc() with no id gets a fresh one, like the Admin SDK.
    doc: (id) => docRef(`${col}/${id ?? `auto${(autoId += 1)}`}`),
    async add(data) {
      autoId += 1;
      const ref = docRef(`${col}/auto${autoId}`);
      await ref.set(data);
      return ref;
    },
    where: (field, op, value) => {
      if (!OPS[op]) throw new Error(`fakeFirestore supports only ${Object.keys(OPS).join(' ')}, got ${op}`);
      return collectionRef(col, [...filters, [field, op, value]], order);
    },
    orderBy: (field) => collectionRef(col, filters, field),
    limit: () => collectionRef(col, filters, order), // small fixtures: no need to cut
    async get() {
      const docs = [...store.keys()]
        .filter((p) => isDirectChild(p, col))
        .filter((p) => filters.every(([f, op, v]) => OPS[op](ms(store.get(p)[f]), ms(v))))
        .sort((a, b) => (order ? ms(store.get(a)[order]) - ms(store.get(b)[order]) : 0))
        .map(snapshot);
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });

  return {
    store,
    collection: (name) => collectionRef(name),
    doc: (path) => docRef(path),
    batch() {
      const writes = [];
      return {
        set: (ref, data, opts) => writes.push(() => ref.set(data, opts)),
        update: (ref, data) => writes.push(() => ref.update(data)),
        delete: (ref) => writes.push(() => ref.delete()),
        async commit() {
          for (const w of writes) await w();
        },
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        get: (ref) => ref.get(),
        getAll: (...refs) => Promise.all(refs.map((ref) => ref.get())),
        update: (ref, data) => writes.push(() => ref.update(data)),
        set: (ref, data, opts) => writes.push(() => ref.set(data, opts)),
      };
      const out = await fn(tx);
      for (const w of writes) await w();
      return out;
    },
  };
}
