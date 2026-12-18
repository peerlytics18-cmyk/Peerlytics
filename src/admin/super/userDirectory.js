// PEER-56: the accounts the Users screen has loaded so far, by uid. Pure, so it runs under node --test.

/** prev (a Map) with these accounts added or replaced; a new Map, so React sees the change. */
export function mergeUsers(prev, list = []) {
  const next = new Map(prev);
  for (const u of list) if (u?.id) next.set(u.id, u);
  return next;
}

/** prev without this account. */
export function withoutUser(prev, uid) {
  const next = new Map(prev);
  next.delete(uid);
  return next;
}

/**
 * Which accounts to show: with an institution chosen, only that institution's (all loaded for it);
 * otherwise everything loaded so far. Search and the other filters are applied by userRows().
 */
export function directoryList(map, { collegeId = 'all' } = {}) {
  const all = [...map.values()];
  if (collegeId === 'all') return all;
  return all.filter((u) => (collegeId === 'none' ? !u.collegeId : u.collegeId === collegeId));
}
