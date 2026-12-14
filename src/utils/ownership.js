// Who may rename and delete workspaces, folders and files (PEER-35). firestore.rules enforces
// the same; these only decide which buttons to show.
//   - A workspace: its owner (ownerId), while it isn't locked or past its deadline. Groups made
//     for an assignment belong to the course and can't be renamed or deleted from the app.
//   - A folder or file: the person who made it. Older ones without an owner stay open to every
//     member who may write in the workspace, so nothing becomes impossible to tidy up.
// Writing in a file stays open to every member; only renaming and deleting are the owner's.

export const MAX_NAME = 100;

/** A name as it is saved, or null when it is empty or too long. */
export function cleanName(name) {
  const value = String(name ?? '').replace(/\s+/g, ' ').trim();
  return value && value.length <= MAX_NAME ? value : null;
}

const ownerOk = (uid, item) => Boolean(uid) && (!item?.ownerId || item.ownerId === uid);
const toMs = (value) => {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
};
const isPeople = (uid, group) => (group?.memberIds || []).includes(uid) || (group?.lecturerIds || []).includes(uid);

/** Closed for changes: locked, or its deadline has passed. */
export function workspaceClosed(group, now = Date.now()) {
  const deadline = toMs(group?.deadlineAt);
  return group?.locked === true || (deadline != null && now >= deadline);
}

export function isWorkspaceOwner(uid, group) {
  return Boolean(uid) && group?.ownerId === uid;
}

export function canRenameWorkspace(uid, group, now = Date.now()) {
  return Boolean(group) && !group.assignmentId && isPeople(uid, group) && ownerOk(uid, group) && !workspaceClosed(group, now);
}

export function canDeleteWorkspace(uid, group, now = Date.now()) {
  return canRenameWorkspace(uid, group, now) && !(group.openChecks > 0);
}

/** Rename or delete a folder or file, for someone who may write in the workspace. */
export function canChangeItem(uid, item, { canWrite = true } = {}) {
  return canWrite && Boolean(item) && item.submitted !== true && ownerOk(uid, item);
}
