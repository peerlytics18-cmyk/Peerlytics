// The layout for college admins and super admins:
// white header with the app logo, a 300px sidebar and the mint canvas. Each role has its own
// sidebar and home screen; access is enforced by firestore.rules and the backend, the sidebar
// only shows what the role can use.
import NotificationBell from '../notifications/NotificationBell';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Logo from '../components/Logo';
import { subscribePendingPayments, subscribePendingRequests } from '../firebase/firestoreService';
import Icon from './icons';
import { ADMIN_HOME, ADMIN_NAV, activeNavId, resolveAdminView } from './nav';
import { LeaveGuardContext, Loading, ToastProvider, confirmLeave } from './ui';
import AdminProfile from './AdminProfile';
import './admin.css';

const SCREENS = {
  'ca-overview': lazy(() => import('./college/Overview')),
  'ca-lecturers': lazy(() => import('./college/Lecturers')),
  'ca-plan': lazy(() => import('./college/CollegePlan')),
  'ca-renew': lazy(() => import('./college/RenewPlan')),
  'ca-courses': lazy(() => import('./college/Courses')),
  'ca-usage': lazy(() => import('./college/Usage')),
  'ca-classes': lazy(() => import('./college/Classes')),
  'ca-activity': lazy(() => import('./college/Activity')),
  'sa-home': lazy(() => import('./super/Overview')),
  'sa-queue': lazy(() => import('./super/VerifyPayments')),
  'sa-subs': lazy(() => import('./super/Subscriptions')),
  'sa-plans': lazy(() => import('./super/Plans')),
  'sa-payment': lazy(() => import('./super/PaymentSettings')),
  'sa-colleges': lazy(() => import('./super/Colleges')),
  'sa-users': lazy(() => import('./super/Users')),
  'sa-reports': lazy(() => import('./super/Reports')),
  'sa-audit': lazy(() => import('./super/AuditLog')),
  'sa-grading': lazy(() => import('./super/GradingOversight')),
};

const ROLE_LABEL = { collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };
const VIEW_KEY = 'peerlytics-admin-view';

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || '?';
}

/**
 * The menu under the person's name (PEER-36): Profile settings, light or dark, and Log out.
 * A WAI-ARIA menu button: Escape or a click outside closes it, arrow keys move between items.
 */
function AccountMenu({ user, roleLabel, darkMode, onProfile, onToggleDark, onLogout }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const items = useRef([]);

  useEffect(() => {
    if (!open) return undefined;
    items.current[0]?.focus();
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const onKeyDown = (e) => {
    const list = items.current.filter(Boolean);
    const at = list.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };
  const choose = (action) => () => {
    close();
    action();
  };

  return (
    <div className="acct" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="who"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user?.name || user?.email || 'you'}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="av" aria-hidden="true">{initials(user?.name)}</span>
        <span className="nm">
          <span>{user?.name || user?.email}</span>
          <small>{roleLabel}</small>
        </span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="acct-menu" role="menu" aria-label="Account" onKeyDown={onKeyDown}>
          <div className="acct-head" aria-hidden="true">
            <strong>{user?.name || 'Your account'}</strong>
            <span>{user?.email}</span>
          </div>
          <button ref={(el) => { items.current[0] = el; }} type="button" role="menuitem" onClick={choose(onProfile)}>Profile settings</button>
          <button ref={(el) => { items.current[1] = el; }} type="button" role="menuitem" onClick={choose(onToggleDark)}>
            {darkMode ? 'Light mode' : 'Dark mode'} <span aria-hidden="true">{darkMode ? '☀' : '☾'}</span>
          </button>
          <button ref={(el) => { items.current[2] = el; }} type="button" role="menuitem" className="out" onClick={choose(onLogout)}>Log out</button>
        </div>
      )}
    </div>
  );
}

/** How many documents a live list has, for the badges. */
function useCount(subscribe, enabled) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    return subscribe((list) => setCount((list || []).length));
  }, [subscribe, enabled]);
  return count;
}

export default function AdminShell({ role, user, darkMode, theme, setTheme, onToggleDark, onLogout }) {
  const [view, setView] = useState(() => {
    try {
      return resolveAdminView(role, sessionStorage.getItem(VIEW_KEY)) || ADMIN_HOME[role];
    } catch {
      return ADMIN_HOME[role];
    }
  });
  const isSuper = role === 'superAdmin';
  const badges = { pending: useCount(subscribePendingPayments, isSuper), requests: useCount(subscribePendingRequests, isSuper) };
  const [profileOpen, setProfileOpen] = useState(false);

  const leaveGuard = useRef(null);
  const go = (next) => {
    if (!confirmLeave(leaveGuard)) return;
    const resolved = resolveAdminView(role, next);
    setView(resolved);
    try {
      sessionStorage.setItem(VIEW_KEY, resolved);
    } catch {
      /* private mode */
    }
    window.scrollTo?.(0, 0);
  };

  const Screen = SCREENS[view];
  const active = activeNavId(view);

  return (
    <div className="pl-admin" data-theme={darkMode ? 'dark' : 'light'}>
      <LeaveGuardContext.Provider value={leaveGuard}>
      <ToastProvider>
        <header className="top">
          <Logo variant="banner" darkMode={darkMode} height={44} width="auto" />
          <span className="role-tag">{ROLE_LABEL[role]}</span>
          <span className="spacer" />
          {/* PEER-38: payments and registrations to check, answers to theirs. */}
          {user?.uid && (
            <NotificationBell uid={user.uid} darkMode={darkMode} onOpen={(link) => link.view === 'admin' && go(link.screen)} />
          )}
          <AccountMenu
            user={user}
            roleLabel={ROLE_LABEL[role]}
            darkMode={darkMode}
            onProfile={() => setProfileOpen(true)}
            onToggleDark={onToggleDark}
            onLogout={() => confirmLeave(leaveGuard) && onLogout()}
          />
        </header>
        {profileOpen && (
          <AdminProfile user={user} roleLabel={ROLE_LABEL[role]} theme={theme} setTheme={setTheme} darkMode={darkMode} onClose={() => setProfileOpen(false)} />
        )}

        <div className="shell">
          <nav className="side" aria-label={`${ROLE_LABEL[role]} menu`}>
            {ADMIN_NAV[role].map((item) =>
              item.section ? (
                <div key={item.section} className="sect">{item.section}</div>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  className={`nav${active === item.id ? ' on' : ''}`}
                  aria-current={active === item.id ? 'page' : undefined}
                  onClick={() => go(item.id)}
                >
                  <Icon name={item.icon} />
                  {item.label}
                  {badges[item.badge] > 0 && (
                    <span className="badge num" aria-label={`${badges[item.badge]} waiting`}>{badges[item.badge]}</span>
                  )}
                </button>
              )
            )}
          </nav>
          <main className="main" id="admin-main">
            <div className="page">
              <Suspense fallback={<Loading />}>
                {Screen ? <Screen go={go} user={user} darkMode={darkMode} /> : <Loading />}
              </Suspense>
            </div>
          </main>
        </div>
      </ToastProvider>
      </LeaveGuardContext.Provider>
    </div>
  );
}
