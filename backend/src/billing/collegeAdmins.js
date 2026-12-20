// The admins of one institution: the college's adminUids and anyone with that role there.
// Used to tell them about their subscription (billing/subscriptions.js, jobs/planReminders).

/** Their uids. Reads with `reader` (a transaction) when given; call it among a transaction's reads. */
export async function collegeAdminIds(db, collegeId, reader = { get: (ref) => ref.get() }) {
  const [college, users] = await Promise.all([
    reader.get(db.collection('colleges').doc(collegeId)),
    reader.get(db.collection('users').where('collegeId', '==', collegeId)),
  ]);
  const ids = new Set(college.exists ? college.data().adminUids || [] : []);
  for (const d of users.docs) if (d.data().role === 'collegeAdmin') ids.add(d.id);
  return [...ids];
}
