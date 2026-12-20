// What a notification is and where it may lead (PEER-38). Shared by the backend, which writes
// every notification, and the bell, which reads them. A link is never a URL: it names a screen
// inside the app, and anything not listed here is dropped, on writing and again on reading.

/** The kinds of notification, each with its own icon in the bell. */
export const NOTICE_TYPES = Object.freeze(['handin', 'moved', 'invite', 'payment', 'registration', 'request', 'comment', 'info']);

/** Admin screens a notification may open (src/admin/nav.js). */
// 'sa-queue' is kept for notifications written before PEER-73 (nav.js opens Invoices for it).
export const NOTICE_ADMIN_SCREENS = Object.freeze(['ca-overview', 'ca-plan', 'ca-usage', 'sa-queue', 'sa-invoices', 'sa-colleges']);

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const id = (v) => (typeof v === 'string' && ID.test(v) ? v : null);

/**
 * A link that is safe to store and to follow, or null.
 *   { view: 'workspace', groupId, fileId? }   a workspace, or one document in it
 *   { view: 'submitted', groupId }            Submitted Work for that workspace (lecturers)
 *   { view: 'admin', screen }                 one of NOTICE_ADMIN_SCREENS
 *   { view: 'course', courseId }              a module's page (PEER-60, lecturers' "not started" notices)
 */
export function cleanLink(link) {
  if (!link || typeof link !== 'object') return null;
  if (link.view === 'workspace' && id(link.groupId)) {
    return id(link.fileId) ? { view: 'workspace', groupId: link.groupId, fileId: link.fileId } : { view: 'workspace', groupId: link.groupId };
  }
  if (link.view === 'submitted' && id(link.groupId)) return { view: 'submitted', groupId: link.groupId };
  if (link.view === 'admin' && NOTICE_ADMIN_SCREENS.includes(link.screen)) return { view: 'admin', screen: link.screen };
  if (link.view === 'course' && id(link.courseId)) return { view: 'course', courseId: link.courseId };
  return null;
}

export const noticeType = (type) => (NOTICE_TYPES.includes(type) ? type : 'info');
