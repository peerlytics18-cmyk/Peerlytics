// Where handing in reads live documents (PEER-34). When this process runs live editing
// (attach.js), the collab server gives the newest text straight from memory and can freeze a
// file's connections while it is handed in. Without it, the stored state in collabDocs is read
// and there is nothing to freeze: the collab server elsewhere still closes a file once
// files/{id}.submitted is set or the deadline passes.

let attached = null;

/** attach.js hands over the running collab server (or null when it stops). */
export function useLiveServer(server) {
  attached = server;
}

const noHold = { thaw() {}, seal() {} };

/**
 * { read(name) -> Uint8Array|null, authors(name) -> { clientId: { uid, ... } },
 *   freezeFile(groupId, fileId) -> { thaw, seal } }
 * authors() is who wrote with which editor session (collab/src/authors.js, PEER-40).
 */
export function liveSource(db, server = attached) {
  return {
    async read(name) {
      if (server) return server.readDocument(name);
      const snap = await db.collection('collabDocs').doc(name).get();
      const state = snap.exists ? snap.get('state') : null;
      return state ? new Uint8Array(state) : null;
    },
    async authors(name) {
      if (server?.readAuthors) return server.readAuthors(name);
      const snap = await db.collection('collabAuthors').doc(name).get();
      return (snap.exists && snap.get('clients')) || {};
    },
    freezeFile: (groupId, fileId) => (server ? server.freezeFile(groupId, fileId) : noHold),
  };
}
