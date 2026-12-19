// PEER-65: anonymous marking. An assignment marked anonymously (on unless the lecturer turns it
// off) shows lecturers "Student A", "Student B" ... instead of names from hand-in until they
// release the grades. Shared by the browser and the backend (readGrades, the overview, the hand-in
// notice), so a student has the same label everywhere. No Firebase imports.
//
// It keeps the marking fair; it is not a secret. Some stored records the lecturer's browser reads
// still carry names, so someone looking in the browser's tools could find them.

/** Anonymous while handed in and not released, unless the lecturer turned it off. */
export const isAnonymous = (group) =>
  Boolean(group) && group.anonymousMarking !== false && group.gradesReleased === false;

// FNV-1a: the same small number for the same text in the browser and on the server.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A, B ... Z, AA, AB ... */
export function letters(index) {
  let n = Math.max(0, Math.floor(index));
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
/** Four characters from the workspace id, for individual work where every workspace has one student. */
export function shortCode(id) {
  let h = hash(String(id));
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += CODE[h % CODE.length];
    h = Math.floor(h / CODE.length);
  }
  return out;
}

/**
 * uid -> label for a group's members. In a group the letters follow a scrambled order (not names,
 * not joining order); individual work gets "Student" and a code from the workspace id, so two
 * students of one assignment never share a label.
 */
export function labelsFor(group) {
  const id = String(group?.id || '');
  const uids = [...new Set([...(group?.memberIds || []), ...Object.keys(group?.memberNames || {})])];
  if (group?.individual) return new Map(uids.map((uid) => [uid, `Student ${shortCode(id)}`]));
  const order = uids.map((uid) => [uid, hash(`${id}:${uid}`)]).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  return new Map(order.map(([uid], i) => [uid, `Student ${letters(i)}`]));
}

const norm = (s) => String(s || '').trim().toLowerCase();
export const UNKNOWN_MEMBER = 'A group member';

/**
 * (uid, name) -> what a lecturer sees for that person in this group: the name, or the label while
 * the group is anonymous. A record that kept only a name is matched through memberNames; anyone
 * still not found is "A group member", never their name.
 */
export function namerFor(group, { force = false } = {}) {
  if (!force && !isAnonymous(group)) return (_uid, name) => name;
  const labels = labelsFor(group);
  const byName = new Map(Object.entries(group?.memberNames || {}).map(([uid, n]) => [norm(n), uid]));
  const known = new Set(labels.values());
  return (uid, name) => {
    if (uid && labels.has(uid)) return labels.get(uid);
    const viaName = byName.get(norm(name)) || byName.get(norm(uid));
    if (viaName && labels.has(viaName)) return labels.get(viaName);
    if (known.has(name)) return name;
    if (!name && !uid) return name;
    return UNKNOWN_MEMBER;
  };
}

const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/** A workspace's own name: individual work is named after its student. */
export function maskGroup(group) {
  if (!isAnonymous(group)) return group;
  return group.individual ? { ...group, name: `Student ${shortCode(group.id)}` } : group;
}

/** A submission as the lecturer's lists show it. */
export function maskSubmission(sub, nameOf) {
  if (!sub) return sub;
  return {
    ...sub,
    submittedByName: nameOf(sub.submittedBy, sub.submittedByName),
    ...(sub.studentName !== undefined ? { studentName: nameOf(sub.submittedBy || sub.userId, sub.studentName) } : {}),
    ...(sub.authorship ? { authorship: maskAuthorship(sub.authorship, nameOf) } : {}),
    ...(Array.isArray(sub.sections) ? { sections: maskSections(sub.sections, nameOf) } : {}),
    ...(Array.isArray(sub.pasteEvents) ? { pasteEvents: maskPastes(sub.pasteEvents, nameOf) } : {}),
  };
}

export const maskPastes = (events, nameOf) =>
  (events || []).map((e) => ({ ...e, ...(e.userName !== undefined || e.userId ? { userName: nameOf(e.userId, e.userName) } : {}) }));

export const maskSections = (sections, nameOf) =>
  (sections || []).map((s) => (s.ownerId || s.ownerName ? { ...s, ownerName: nameOf(s.ownerId, s.ownerName) } : s));

export const maskAuthorship = (authorship, nameOf) =>
  authorship && Array.isArray(authorship.authors)
    ? { ...authorship, authors: authorship.authors.map((a) => ({ ...a, name: nameOf(a.uid, a.name) })) }
    : authorship;

const VERSION_WHO = ['author', 'user', 'userName', 'editedBy'];
const maskVersions = (versions, nameOf) =>
  (versions || []).map((v) => {
    const out = { ...v };
    for (const k of VERSION_WHO) if (typeof v[k] === 'string' && v[k]) out[k] = nameOf(v.authorId || v.userId, v[k]);
    return out;
  });

/**
 * A report as the lecturer sees it: the student, the flagged parts' authors, the per-author
 * attribution (keyed again by the label, so a member found by name still matches), the paste
 * events, versions, sections and who wrote what.
 */
export function maskReport(report, nameOf) {
  if (!report) return report;
  const out = { ...report };
  if (report.studentName !== undefined) out.studentName = nameOf(report.userId, report.studentName);
  if (Array.isArray(report.flaggedContent)) {
    out.flaggedContent = report.flaggedContent.map((f) => {
      if (!f.authorName && !f.author && !f.authorId) return f;
      const name = nameOf(f.authorId, f.authorName || f.author);
      return { ...f, authorName: name, ...(f.author ? { author: name } : {}), authorInitials: initialsOf(name.replace(/^Student /, '')) };
    });
  }
  if (report.authorAttribution && typeof report.authorAttribution === 'object') {
    const attribution = {};
    for (const [key, entry] of Object.entries(report.authorAttribution)) {
      const name = nameOf(entry?.userId, entry?.name);
      const masked = { ...entry, name, initials: initialsOf(name.replace(/^Student /, '')) };
      if (key.startsWith('name:')) attribution[`name:${norm(name)}`] = masked;
      else attribution[key] = masked;
    }
    out.authorAttribution = attribution;
  }
  if (Array.isArray(report.pasteEvents)) out.pasteEvents = maskPastes(report.pasteEvents, nameOf);
  if (Array.isArray(report.versionHistory)) out.versionHistory = maskVersions(report.versionHistory, nameOf);
  if (Array.isArray(report.sections)) out.sections = maskSections(report.sections, nameOf);
  if (report.authorship) out.authorship = maskAuthorship(report.authorship, nameOf);
  return out;
}

/** Roster entries (analytics members): the name fields only; ids stay for grading. */
export const maskMembers = (members, nameOf) =>
  (members || []).map((m) => {
    const name = nameOf(m.uid || m.id, m.name || m.displayName || m.fullName);
    return { ...m, name, ...(m.displayName ? { displayName: name } : {}), ...(m.fullName ? { fullName: name } : {}), ...(m.email ? { email: '' } : {}) };
  });

/** Activity entries name who did it in `user`; "System" lines stay. */
export const maskActivity = (entries, nameOf) =>
  (entries || []).map((e) => (e.user && e.user !== 'System' ? { ...e, user: nameOf(e.userId, e.user) } : e));
