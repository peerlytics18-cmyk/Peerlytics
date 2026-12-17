// In-memory stand-ins for firebase-admin Auth and Firestore, used by the unit tests only.
// The emulator test (auth.emulator.itest.js) exercises the real SDK.

function authError(code) {
  return Object.assign(new Error(code), { code });
}

/** tokens: { [idToken]: decodedClaims | errorCode } */
export function fakeAuth({ users = {}, tokens = {} } = {}) {
  const calls = { setCustomUserClaims: [], revokeRefreshTokens: [] };
  return {
    calls,
    users,
    async verifyIdToken(token, checkRevoked) {
      if (checkRevoked !== true) throw new Error('verifyIdToken must be called with checkRevoked=true');
      const entry = tokens[token];
      if (!entry) throw authError('auth/argument-error');
      if (typeof entry === 'string') throw authError(entry);
      return entry;
    },
    async getUser(uid) {
      if (!users[uid]) throw authError('auth/user-not-found');
      return { uid, customClaims: users[uid].customClaims };
    },
    async setCustomUserClaims(uid, claims) {
      calls.setCustomUserClaims.push({ uid, claims });
      users[uid] = { ...users[uid], customClaims: claims };
    },
    async revokeRefreshTokens(uid) {
      calls.revokeRefreshTokens.push(uid);
    },
  };
}

export function fakeDb(initial = {}) {
  const store = new Map(Object.entries(initial)); // 'users/uid' -> data
  const snapshot = (id, key) => ({
    id,
    exists: store.has(key),
    get: (field) => store.get(key)?.[field],
    data: () => store.get(key),
    ref: docRef(key.slice(0, key.length - id.length - 1), id),
  });
  // Top-level documents of a collection matching where() filters ('==' and 'array-contains').
  const query = (col, filters) => ({
    where: (field, op, value) => query(col, [...filters, [field, op, value]]),
    async get() {
      const docs = [...store.keys()]
        .filter((k) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes('/'))
        .filter((k) => filters.every(([f, op, v]) => (op === 'array-contains' ? (store.get(k)[f] || []).includes(v) : store.get(k)[f] === v)))
        .map((k) => snapshot(k.slice(col.length + 1), k));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });
  function docRef(col, id) {
    return {
      key: `${col}/${id}`,
      id,
      collection: (sub) => ({ doc: (subId) => docRef(`${col}/${id}/${sub}`, subId ?? `auto-${(autoId += 1)}`) }),
      async delete() {
        store.delete(this.key);
      },
      async set(data, opts) {
        store.set(this.key, opts?.merge ? { ...store.get(this.key), ...data } : { ...data });
      },
      async update(data) {
        store.set(this.key, { ...store.get(this.key), ...data });
      },
      async get() {
        return snapshot(id, `${col}/${id}`);
      },
    };
  }
  let autoId = 0;
  return {
    store,
    batch() {
      const writes = [];
      return {
        set: (ref, data, opts) => writes.push(() => ref.set(data, opts)),
        update: (ref, data) => writes.push(() => ref.update(data)),
        delete: (ref) => writes.push(() => store.delete(ref.key)),
        commit: async () => { for (const w of writes) await w(); },
      };
    },
    collection(col) {
      return {
        doc: (id) => docRef(col, id ?? `auto-${(autoId += 1)}`),
        where: (field, op, value) => query(col, [[field, op, value]]),
        async get() {
          const docs = [...store.keys()]
            .filter((k) => k.startsWith(`${col}/`))
            .map((k) => snapshot(k.slice(col.length + 1), k));
          return { docs };
        },
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        get: async (ref) => snapshot(ref.id, ref.key),
        set: (ref, data, opts) => writes.push(() => ref.set(data, opts)),
      };
      const out = await fn(tx);
      for (const w of writes) await w();
      return out;
    },
  };
}
