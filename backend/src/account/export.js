// PEER-60: "Download my data". Everything Peerlytics holds about one person, as JSON: the profile,
// class, workspaces they are in with their own writing counts, tasks and paste events, their
// grades once released, hand-ins, notifications and the feedback they sent. Other people's
// data in the same workspaces is left out; the documents themselves open in the app.

const plain = (value) => {
  if (value == null || typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
};
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...plain(d.data()) }));
const one = (snap) => (snap.exists ? plain(snap.data()) : null);

/** Keeps a workspace to what concerns this person: never other members' names or ids. */
function workspaceView(id, g, uid) {
  const handedIn = (g.submittedToLecturers || []).length > 0;
  return {
    id,
    name: g.name || null,
    assignmentTitle: g.assignmentTitle || null,
    courseCode: g.courseCode || null,
    deadline: plain(g.deadlineAt || g.deadline || null),
    individual: Boolean(g.individual),
    isOwner: g.ownerId === uid,
    memberCount: (g.memberIds || []).length,
    handedIn,
    gradesReleased: handedIn ? g.gradesReleased !== false : null,
  };
}

export async function exportAccount(db, uid, { now = Date.now } = {}) {
  const users = db.collection('users').doc(uid);
  const [profile, notifications, tokens, cls, groups, submissions, reports, feedback] = await Promise.all([
    users.get(),
    users.collection('notifications').get(),
    users.collection('fcmTokens').get(),
    db.collection('studentClasses').doc(uid).get(),
    db.collection('groups').where('memberIds', 'array-contains', uid).get(),
    db.collection('submissions').where('userId', '==', uid).get(),
    db.collection('reports').where('userId', '==', uid).get(),
    db.collection('feedback').where('uid', '==', uid).get(),
  ]);

  const workspaces = await Promise.all(groups.docs.map(async (d) => {
    const g = d.data();
    const view = workspaceView(d.id, g, uid);
    const ref = db.collection('groups').doc(d.id);
    const [metrics, tasks, pastes, grade, overrides] = await Promise.all([
      db.collection('analytics').doc(d.id).collection('members').doc(uid).get(),
      ref.collection('tasks').where('assigneeId', '==', uid).get(),
      ref.collection('pasteEvents').where('userId', '==', uid).get(),
      view.gradesReleased ? ref.collection('grades').doc(uid).get() : null,
      view.gradesReleased ? ref.collection('overrides').where('memberId', '==', uid).get() : null,
    ]);
    const m = one(metrics);
    return {
      ...view,
      writing: m ? { edits: m.edits ?? 0, minutes: m.timeSpent ?? 0, lastActive: m.lastActive ?? null } : null,
      tasks: rows(tasks).map(({ id, title, done, doneAt, dueAt }) => ({ id, title: title ?? null, done: done === true, doneAt: doneAt ?? null, dueAt: dueAt ?? null })),
      pasteEvents: rows(pastes).map(({ id, fileId, changeType, contentSnippet, timestamp, createdAt }) => ({ id, fileId: fileId ?? null, changeType: changeType ?? null, pastedText: contentSnippet ?? '', at: createdAt ?? timestamp ?? null })),
      grade: grade?.exists ? (({ grade: value, partNotes, overrideReason, updatedAt }) => ({ grade: value ?? null, partNotes: partNotes || {}, note: overrideReason || '', updatedAt: updatedAt ?? null }))(plain(grade.data())) : null,
      gradeChanges: overrides ? rows(overrides).map(({ grade: value, suggestedGrade, reason, createdAt }) => ({ grade: value ?? null, suggestedGrade: suggestedGrade ?? null, reason: reason || '', at: createdAt ?? null })) : [],
    };
  }));

  const p = one(profile) || {};
  return {
    about: 'Everything Peerlytics holds about you, made on request. Other people in your workspaces are left out. Peerlytics never records what you type, only time, counts, pastes and versions.',
    exportedAt: new Date(now()).toISOString(),
    profile: {
      uid,
      name: p.name ?? null,
      email: p.email ?? null,
      role: p.role ?? null,
      collegeId: p.collegeId ?? null,
      classSection: p.classSection ?? null,
      language: p.language ?? null,
      theme: p.theme ?? null,
      weeklyDigest: p.weeklyDigest ?? null,
      createdAt: p.createdAt ?? null,
      nameChangedAt: p.nameChangedAt ?? null,
    },
    class: one(cls),
    pushDevices: tokens.size,
    workspaces,
    handIns: rows(submissions).map(({ id, workspaceId, groupId, fileName, status, submittedAt, createdAt }) => ({ id, workspaceId: workspaceId || groupId || null, fileName: fileName ?? null, status: status ?? null, at: submittedAt ?? createdAt ?? null })),
    reports: rows(reports).map(({ id, groupId, fileName, createdAt, updatedAt }) => ({ id, groupId: groupId ?? null, fileName: fileName ?? null, at: createdAt ?? updatedAt ?? null })),
    notifications: rows(notifications).map(({ id, type, message, actorName, read, createdAt }) => ({ id, type, message, from: actorName ?? null, read: read === true, at: createdAt ?? null })),
    feedbackSent: rows(feedback).map(({ id, kind, message, page, status, createdAt }) => ({ id, kind, message, page: page ?? null, status, at: createdAt ?? null })),
  };
}
