// What the bell shows for each notification (PEER-38). Pure, so it is tested without a browser.
import { cleanLink, noticeType } from '../utils/notificationLinks.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** "Just now", "5 min ago", "2 h ago", "Yesterday", "3 days ago", then the date. */
export function timeAgo(ms, now = Date.now()) {
  if (ms == null) return 'Just now'; // the server time is not back yet
  const ago = Math.max(0, now - ms);
  if (ago < MIN) return 'Just now';
  if (ago < HOUR) return `${Math.floor(ago / MIN)} min ago`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} h ago`;
  if (ago < 2 * DAY) return 'Yesterday';
  if (ago < 7 * DAY) return `${Math.floor(ago / DAY)} days ago`;
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Notifications from before PEER-38 had no link or kind; read them the same way.
function oldLink(n) {
  if (n.type === 'invite' && n.groupId) return { view: 'workspace', groupId: n.groupId };
  return null;
}
const oldType = (n) => (n.type === 'invite' ? 'moved' : n.type === 'billing' ? 'payment' : n.type);

/** One row of the bell. Its link is checked again here: only screens inside the app. */
export function noticeView(n, now = Date.now()) {
  const at = toMillis(n.createdAt);
  return {
    id: n.id,
    type: noticeType(oldType(n)),
    actorName: typeof n.actorName === 'string' && n.actorName ? n.actorName : null,
    message: String(n.message || ''),
    at,
    when: timeAgo(at, now),
    read: n.read === true,
    link: cleanLink(n.link) || cleanLink(oldLink(n)),
  };
}

export const unreadCount = (list) => list.filter((n) => !n.read).length;
export const shownIn = (list, tab) => (tab === 'unread' ? list.filter((n) => !n.read) : list);
export const isGradeRelease = (notice) => /^released the grades for\b/i.test(notice?.message || '');
/** The badge: 1 to 9, then "9+". */
export const badgeText = (count) => (count > 9 ? '9+' : String(count));
