// The bell and its panel (PEER-38), for every role: in the dashboard header and in the admin
// screens. Unread and All, mark all as read, an icon per kind, who did it and how long ago.
// Pressing a notification marks it read and opens the screen it names; a link is only ever one
// of the screens in utils/notificationLinks.js, never an address.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  deleteUserNotification,
  markUserNotificationRead,
  markUserNotificationsRead,
  subscribeUserNotifications,
} from '../firebase/firestoreService';
import { badgeText, isGradeRelease, noticeView, shownIn, unreadCount } from './notificationLogic';
import './notifications.css';

const PATHS = {
  handin: 'M4 13h4l2 3h4l2-3h4M5 5h14l1 8v6H4v-6l1-8z',
  comment: 'M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z',
  moved: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8-2 3 3-3 3m-4-3h7',
  invite: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 8v6m3-3h-6',
  payment: 'M3 6h18v12H3zM3 10h18M7 15h3',
  registration: 'M4 21V9l8-5 8 5v12M9 21v-6h6v6M3 21h18',
  request: 'M12 3v4m0 10v4M5 12H3m18 0h-2M7 7 5.5 5.5m11 11L18 18M7 17l-1.5 1.5m11-11L18 6M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
};
const KIND = { handin: 'Handed in', moved: 'Group', invite: 'Workspace', payment: 'Payment', registration: 'Registration', request: 'To check', comment: 'Comment', info: 'Notice' };

function TypeIcon({ type }) {
  return (
    <span className={`nb-icon nb-${type}`} aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={PATHS[type] || PATHS.info} />
      </svg>
    </span>
  );
}

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" />
    </svg>
  );
}

/**
 * @param {{ uid: string, darkMode?: boolean, onOpen: (link: object) => void, buttonClassName?: string, buttonStyle?: object }} props
 *   onOpen gets a link from cleanLink(); the host decides how to show that screen.
 */
export default function NotificationBell({ uid, darkMode = false, onOpen, onSettings, buttonClassName = '', buttonStyle }) {
  const [raw, setRaw] = useState([]);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const wrapRef = useRef(null);
  const panelRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();

  useEffect(() => subscribeUserNotifications(uid, (list, err) => { setRaw(list); setError(err); }), [uid]);

  // "5 min ago" keeps moving while the panel is open.
  useEffect(() => {
    if (!open) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const key = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const list = useMemo(() => raw.map((n) => noticeView(n, now)), [raw, now]);
  const unread = unreadCount(list);
  const shown = shownIn(list, tab).filter((n) => [n.message, n.actorName, KIND[n.type]].some((s) => String(s || '').toLowerCase().includes(query.trim().toLowerCase())));

  const press = (n) => {
    if (!n.read) markUserNotificationRead(uid, n.id).catch(() => {});
    if (n.link) {
      setOpen(false);
      onOpen(n.link, n);
    } else if (isGradeRelease(n)) {
      setOpen(false);
      onOpen({ view: 'progress' }, n);
    }
  };
  const markAll = () => markUserNotificationsRead(uid, list.filter((n) => !n.read).map((n) => n.id)).catch(() => {});
  const remove = (n) => deleteUserNotification(uid, n.id).catch(() => {});

  return (
    <div className="nb" data-theme={darkMode ? 'dark' : 'light'} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`nb-bell ${buttonClassName}`}
        style={buttonStyle}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <BellIcon />
        {unread > 0 && <span className="nb-badge" aria-hidden="true">{badgeText(unread)}</span>}
      </button>

      {open && (
        <div id={panelId} ref={panelRef} className="nb-panel" role="dialog" aria-label="Notifications" tabIndex={-1}>
          <div className="nb-head">
            <h2>Notifications</h2>
            <button type="button" className="nb-link" onClick={markAll} disabled={unread === 0}>Mark all as read</button>
          </div>
          <div className="nb-tabs" role="tablist" aria-label="Show">
            {[['all', 'All'], ['unread', unread ? `Unread (${unread})` : 'Unread']].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className="nb-tab" onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          <input className="nb-search" type="search" aria-label="Search notifications" placeholder="Search notifications" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="nb-list" aria-live="polite">
            {error && <li className="nb-empty">Notifications could not be loaded. Check your connection.</li>}
            {!error && shown.length === 0 && (
              <li className="nb-empty">{query ? 'No matching notifications.' : tab === 'unread' ? "You're all caught up." : 'No notifications yet.'}</li>
            )}
            {shown.map((n) => (
              <li key={n.id} className={`nb-item ${n.read ? '' : 'is-unread'}`}>
                <button type="button" className="nb-main" onClick={() => press(n)} aria-disabled={!n.link && n.read ? true : undefined}>
                  <TypeIcon type={n.type} />
                  <span className="nb-text">
                    <span className="nb-msg">
                      {isGradeRelease(n) ? <b>Lecturer </b> : n.actorName && <b>{n.actorName} </b>}
                      {n.message}
                    </span>
                    <span className="nb-meta">
                      {isGradeRelease(n) ? 'Grade released' : KIND[n.type]} · <time dateTime={n.at ? new Date(n.at).toISOString() : undefined}>{n.when}</time>
                      {!n.read && <span className="nb-sr"> · unread</span>}
                    </span>
                  </span>
                  {!n.read && <span className="nb-dot" aria-hidden="true" />}
                </button>
                <button type="button" className="nb-remove" aria-label={`Remove: ${n.actorName ? `${n.actorName} ` : ''}${n.message}`} title="Remove" onClick={() => remove(n)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              </li>
            ))}
          </ul>
          {onSettings && (
            <div className="nb-foot">
              <button type="button" className="nb-link" onClick={() => { setOpen(false); onSettings(); }}>Notification settings</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
