// Who wrote what (PEER-40). Every Yjs change carries the client id of the editor session that
// made it, and each piece of text keeps that id. A browser can pick any client id, so a client
// id alone proves nothing; this server knows which signed-in account sent each change (the
// connection was checked in onAuthenticate), so it records, per document:
//
//   clientId -> { uid, from, to, chars, bulk, seededBelow?, disputed? }
//
//   uid          the account whose connection first sent changes with this client id
//   from, to     first and last time (ms) it sent a change
//   chars        characters it inserted, kept or later deleted
//   bulk         changes that inserted 200 characters or more at once (a paste, a drop, an undo)
//   seededBelow  the first-time copy of older text (seed.js) was made by this session: its
//                items below this clock are that copy, not its own writing
//   disputed     another account sent changes with the same client id: its text is credited
//                to nobody, so nobody can write text that shows up as someone else's
//
// Nothing of the text itself is kept here: only ids, times and counts (docs/privacy-notice.md).
// Stored in collabAuthors/{documentName}, which no client can read or write (firestore.rules).
import * as Y from 'yjs';

export const BULK_CHARS = 200;

/** Inserted characters and the clock range per client id in one Yjs update. */
export function updateSummary(update) {
  const out = new Map(); // client -> { chars, end }
  const { structs } = Y.decodeUpdate(update);
  for (const struct of structs) {
    const client = struct.id.client;
    const entry = out.get(client) || { chars: 0, end: 0 };
    if (typeof struct.content?.str === 'string') entry.chars += struct.content.str.length;
    entry.end = Math.max(entry.end, struct.id.clock + struct.length);
    out.set(client, entry);
  }
  return out;
}

/**
 * @param {{ load(name): Promise<object|null>, save(name, clients): Promise<void> }} store
 */
export function createAuthorRegistry(store, { now = () => Date.now(), log = console } = {}) {
  const docs = new Map(); // name -> { clients: Map(id -> entry), dirty: Set(id) }

  async function open(name) {
    if (docs.has(name)) return docs.get(name);
    const stored = (await store.load(name).catch((err) => {
      log.error?.(`[collab] could not read the authors of ${name}: ${err.message}`);
      return null;
    })) || {};
    const entry = { clients: new Map(Object.entries(stored)), dirty: new Set() };
    // Opened twice at the same moment: keep the first.
    if (!docs.has(name)) docs.set(name, entry);
    return docs.get(name);
  }

  return {
    open,
    /**
     * A change from a signed-in connection was applied. `seed` is true for the first change of
     * the session that copies older text in (seed.js).
     */
    record(name, uid, update, { seed = false } = {}) {
      const doc = docs.get(name);
      if (!doc || !uid) return;
      const at = now();
      for (const [client, { chars, end }] of updateSummary(update)) {
        const id = String(client);
        const known = doc.clients.get(id);
        if (known && known.uid !== uid) {
          if (!known.disputed) log.info?.(`[collab] client id ${id} of ${name} used by two accounts; credited to nobody`);
          doc.clients.set(id, { ...known, disputed: true, to: at });
        } else {
          const next = known
            ? { ...known, to: at, chars: (known.chars || 0) + chars, bulk: (known.bulk || 0) + (chars >= BULK_CHARS && !seed ? 1 : 0) }
            : { uid, from: at, to: at, chars, bulk: chars >= BULK_CHARS && !seed ? 1 : 0 };
          if (seed) {
            next.seededBelow = Math.max(next.seededBelow || 0, end);
            next.chars = known?.chars || 0;
          }
          doc.clients.set(id, next);
        }
        doc.dirty.add(id);
      }
    },
    /** Store what changed since the last time. */
    async flush(name) {
      const doc = docs.get(name);
      if (!doc || !doc.dirty.size) return;
      const changed = {};
      for (const id of doc.dirty) changed[id] = doc.clients.get(id);
      doc.dirty.clear();
      try {
        await store.save(name, changed);
      } catch (err) {
        for (const id of Object.keys(changed)) doc.dirty.add(id);
        throw err;
      }
    },
    /** Everything known for a document, from memory while it is open, else as stored. */
    async read(name) {
      const doc = docs.get(name);
      if (doc) return Object.fromEntries(doc.clients);
      return (await store.load(name)) || {};
    },
    forget(name) {
      docs.delete(name);
    },
  };
}
