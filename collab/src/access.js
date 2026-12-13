// Who may open which document, and whether they may write. Pure functions; the same rules
// as firestore.rules for workspace content (see docs/auth-contract.md for roles).

// One Yjs document per workspace file, "group:<groupId>:file:<fileId>", and with sections
// (PEER-32) one per section of it, "group:<groupId>:file:<fileId>:section:<sectionId>".
// Who owns a section is kept in Firestore (groups/{g}/files/{f}/sections/{id}), never in Yjs,
// so a student can't make themselves the owner by editing the shared document.
const ID = '([A-Za-z0-9_-]{1,128})';
const DOC_NAME = new RegExp(`^group:${ID}:file:${ID}(?::section:${ID})?$`);

export function documentName(groupId, fileId, sectionId = null) {
  const base = `group:${groupId}:file:${fileId}`;
  return sectionId ? `${base}:section:${sectionId}` : base;
}

/** { groupId, fileId, sectionId } (sectionId null for the whole-file document), or null. */
export function parseDocumentName(name) {
  const m = DOC_NAME.exec(String(name || ''));
  return m ? { groupId: m[1], fileId: m[2], sectionId: m[3] ?? null } : null;
}

/**
 * May this person write in this section? Anyone may write in a section nobody owns yet;
 * once owned, only its owner and the editors they added. Reading is decided by decideAccess.
 */
export function canWriteSection(uid, section) {
  if (!uid || !section) return false;
  if (!section.ownerId) return true;
  return section.ownerId === uid || (Array.isArray(section.editorIds) && section.editorIds.includes(uid));
}

/** groups/{id}.deadlineAt (a Firestore Timestamp) as ms, or Infinity when there is none. */
export function deadlineMs(group) {
  return typeof group?.deadlineAt?.toMillis === 'function' ? group.deadlineAt.toMillis() : Infinity;
}

/**
 * Returns { allow: false, reason } or { allow: true, readOnly }.
 * - Student members write, until the file is submitted, the deadline passes or the workspace is locked.
 * - A lecturer of the group reads only after a student submitted to them, and never writes.
 * - Everyone else is refused.
 */
export function decideAccess({ uid, role, group, file, now = Date.now() }) {
  if (!uid) return { allow: false, reason: 'NO_TOKEN' };
  if (!group) return { allow: false, reason: 'NO_WORKSPACE' };
  if (!file) return { allow: false, reason: 'NO_FILE' };

  const memberIds = group.memberIds || [];
  const lecturerIds = group.lecturerIds || [];
  const submittedTo = group.submittedToLecturers || [];

  if (role !== 'lecturer' && memberIds.includes(uid)) {
    return { allow: true, readOnly: group.locked === true || file.submitted === true || now >= deadlineMs(group) };
  }
  if (role === 'lecturer' && lecturerIds.includes(uid) && submittedTo.includes(uid)) {
    return { allow: true, readOnly: true };
  }
  if (role === 'lecturer' && lecturerIds.includes(uid)) {
    return { allow: false, reason: 'NOT_SUBMITTED' };
  }
  return { allow: false, reason: 'NOT_A_MEMBER' };
}
