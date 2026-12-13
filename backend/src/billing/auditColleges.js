// Which institutions an audit entry is about (PEER-36). Stored as `collegeIds` on every entry so
// a college admin can read the entries about their own institution (GET /api/college/activity),
// and nothing else. Empty ids ('' for a single AI check) are dropped.
export function collegeIdsOf(...ids) {
  return [...new Set(ids.filter((id) => typeof id === 'string' && id.trim()))];
}
