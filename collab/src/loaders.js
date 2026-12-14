// The loaders createCollabServer needs, backed by Firestore. Only uses the { auth, db } it is
// given, without importing firebase-admin, so the API can pass its own Admin SDK when it runs
// live editing itself (backend/src/collab/attach.js).

export function firebaseLoaders({ auth, db }) {
  const data = (snap) => (snap.exists ? snap.data() : null);
  const fileRef = (groupId, fileId) => db.collection('groups').doc(groupId).collection('files').doc(fileId);
  const sectionsOf = (groupId, fileId) => fileRef(groupId, fileId).collection('sections');
  return {
    // `true` also rejects tokens revoked after a role change (docs/auth-contract.md).
    verifyToken: (token) => auth.verifyIdToken(token, true),
    loadRole: async (uid) => data(await db.collection('users').doc(uid).get())?.role ?? null,
    loadGroup: async (groupId) => data(await db.collection('groups').doc(groupId).get()),
    loadFile: async (groupId, fileId) => data(await fileRef(groupId, fileId).get()),
    // Sections (PEER-32): written only by the backend (backend/src/sections).
    loadSection: async (groupId, fileId, sectionId) => data(await sectionsOf(groupId, fileId).doc(sectionId).get()),
    hasSections: async (groupId, fileId) => !(await sectionsOf(groupId, fileId).limit(1).get()).empty,
    watchSection: (groupId, fileId, sectionId, onData) =>
      sectionsOf(groupId, fileId)
        .doc(sectionId)
        .onSnapshot(
          (snap) => onData(data(snap)),
          // Can't tell who may write any more: nobody may until the next connection.
          () => onData(null)
        ),
  };
}
