// Where each document's Yjs state lives between sessions.
// Firestore: collabDocs/{documentName} = { state: bytes, updatedAt }, and who wrote with which
// client id in collabAuthors/{documentName} = { clients: { id: {...} }, updatedAt } (authors.js,
// PEER-40). Clients can't read or write either (firestore.rules); only this server does.

// Firestore documents max out at 1 MiB; leave room for the other fields.
export const MAX_STATE_BYTES = 1_000_000;

export function createFirestoreStorage(db, { log = console } = {}) {
  const ref = (name) => db.collection('collabDocs').doc(name);
  const authorsRef = (name) => db.collection('collabAuthors').doc(name);
  return {
    authors: {
      async load(name) {
        const snap = await authorsRef(name).get();
        return snap.exists ? snap.get('clients') || {} : null;
      },
      async save(name, clients) {
        await authorsRef(name).set({ clients, updatedAt: new Date() }, { merge: true });
      },
    },
    async load(name) {
      const snap = await ref(name).get();
      const state = snap.exists ? snap.get('state') : null;
      return state ? new Uint8Array(state) : null;
    },
    async store(name, state) {
      if (state.byteLength > MAX_STATE_BYTES) {
        log.error(`[collab] ${name} is ${state.byteLength} bytes, over the ${MAX_STATE_BYTES} limit; not stored`);
        return false;
      }
      await ref(name).set({ state: Buffer.from(state), updatedAt: new Date() });
      return true;
    },
  };
}

/** In-memory storage for tests and local runs without Firebase. */
export function createMemoryStorage() {
  const docs = new Map();
  const authors = new Map();
  return {
    docs,
    authors: {
      stored: authors,
      async load(name) {
        return authors.has(name) ? structuredClone(authors.get(name)) : null;
      },
      async save(name, clients) {
        authors.set(name, { ...(authors.get(name) || {}), ...structuredClone(clients) });
      },
    },
    async load(name) {
      return docs.get(name) ?? null;
    },
    async store(name, state) {
      docs.set(name, new Uint8Array(state));
      return true;
    },
  };
}
