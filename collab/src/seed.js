// First-time seeding. A file that already has text in Firestore (written by the old sync)
// but no Yjs state yet must get that text exactly once, even when several members open it
// at the same moment. The server can't turn HTML into the editor's schema itself, so it asks
// exactly one writable client to do it with a stateless "seed" message. If that client
// leaves before the document has content, the next writable client is asked.

export const SEED_MESSAGE = JSON.stringify({ type: 'seed' });
// From the client, just before it sends the copy (src/collab/liveDoc.js announceSeed).
export const SEEDING_TYPE = 'seeding';

export function createSeedCoordinator() {
  const pending = new Set();
  const seeders = new Map(); // documentName -> socketId
  const awaitingSeed = new Map(); // documentName -> socketId whose next change is the copy
  const used = new Set(); // documents whose copy was announced already

  function offer(name, connection) {
    if (!pending.has(name) || !connection || connection.readOnly) return false;
    pending.delete(name);
    seeders.set(name, connection.socketId);
    connection.sendStateless(SEED_MESSAGE);
    return true;
  }

  return {
    /** The document was loaded with no stored state. */
    markEmpty(name) {
      pending.add(name);
    },
    offer,
    /**
     * The asked client says its next change is the copy (it sends nothing when there is no
     * older text). Only the client that was asked, and only once.
     */
    seeding(name, socketId) {
      if (seeders.get(name) !== socketId || used.has(name)) return false;
      used.add(name);
      awaitingSeed.set(name, socketId);
      return true;
    },
    /**
     * True once, for the change that follows seeding(): that change is the copy of the older
     * text, not the client's own writing (collab/src/authors.js).
     */
    takeSeedChange(name, socketId) {
      if (awaitingSeed.get(name) !== socketId) return false;
      awaitingSeed.delete(name);
      return true;
    },
    /** A connection left. `connections` are the ones still open on the document. */
    released(name, socketId, { isEmpty, connections = [] }) {
      if (seeders.get(name) !== socketId) return;
      seeders.delete(name);
      awaitingSeed.delete(name);
      if (!isEmpty) return;
      pending.add(name);
      for (const connection of connections) {
        if (offer(name, connection)) break;
      }
    },
    /** The document was unloaded from memory. */
    forget(name) {
      pending.delete(name);
      seeders.delete(name);
      awaitingSeed.delete(name);
      used.delete(name);
    },
    isPending: (name) => pending.has(name),
  };
}
