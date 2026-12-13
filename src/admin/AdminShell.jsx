// The layout for college admins and super admins:
// white header with the app logo, a 300px sidebar and the mint canvas. Each role has its own
// sidebar and home screen; access is enforced by firestore.rules and the backend, the sidebar
// only shows what the role can use.
import React, { lazy, Suspense, useEffect, useState } from 'react';
import Logo from '../components/Logo';
import { subscribePendingPayments, subscribePendingRequests } from '../firebase/firestoreService';
import Icon from './icons';
import { ADMIN_HOME, ADMIN_NAV, activeNavId, resolveAdminView } from './nav';
import { Loading, Modal, ToastProvider } from './ui';
import AdminProfile from './AdminProfile';
import './admin.css';

const SCREENS = {
  'ca-overview': lazy(() => import('./college/Overview')),
  'ca-lecturers': lazy(() => import('./college/Lecturers')),
  'ca-plan': lazy(() => import('./college/CollegePlan')),
  'ca-renew': lazy(() => import('./college/RenewPlan')),
  'ca-courses': lazy(() => import('./college/Courses')),
  'ca-usage': lazy(() => import('./college/Usage')),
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

  const go = (next) => {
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
      <ToastProvider>
        <header className="top">
          <Logo variant="banner" darkMode={darkMode} height={44} width="auto" />
          <span className="role-tag">{ROLE_LABEL[role]}</span>
          <span className="spacer" />
          <button type="button" className="hbtn" onClick={onToggleDark} aria-pressed={darkMode}>
            <span className="lbl">{darkMode ? 'Light mode' : 'Dark mode'}</span>
            <span aria-hidden="true">{darkMode ? '☀' : '☾'}</span>
          </button>
          <div className="who">
            <span className="av" aria-hidden="true">{initials(user?.name)}</span>
            <div className="nm">
              <span>{user?.name || user?.email}</span>
              <small>{ROLE_LABEL[role]}</small>
            </div>
          </div>
          <button type="button" className="hbtn" onClick={() => setProfileOpen(true)}>Profile settings</button>
          <button type="button" className="hbtn" onClick={onLogout}>Log out</button>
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
    </div>
  );
}
