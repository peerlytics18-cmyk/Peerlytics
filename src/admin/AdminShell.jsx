// The layout for college admins and super admins:
// the same header, 220px sidebar and page padding as the student and lecturer dashboard (PEER-39), and the mint canvas and the mint canvas. Each role has its own
// sidebar and home screen; access is enforced by firestore.rules and the backend, the sidebar
// only shows what the role can use.
import NotificationBell from '../notifications/NotificationBell';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Logo from '../components/Logo';
import UserAvatar from '../components/UserAvatar';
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
          {/* PEER-39: the same buttons, sizes and order as the student and lecturer header. */}
          <button type="button" className="hbtn" onClick={onToggleDark}>{darkMode ? 'Light' : 'Dark'}</button>
          {/* PEER-38: payments and registrations to check, answers to theirs. */}
          {user?.uid && (
            <NotificationBell uid={user.uid} darkMode={darkMode} onOpen={(link) => link.view === 'admin' && go(link.screen)} />
          )}
          <UserAvatar user={{ ...user, role: ROLE_LABEL[role] }} darkMode={darkMode} onProfileClick={() => setProfileOpen(true)} />
          <button type="button" className="hbtn" onClick={() => confirmLeave(leaveGuard) && onLogout()}>Logout</button>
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
