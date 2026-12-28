// The layout for college admins and super admins:
// the same header, 220px sidebar and page padding as the student and lecturer dashboard (PEER-39), and the mint canvas. Each role has its own
// sidebar and home screen; access is enforced by firestore.rules and the backend, the sidebar
// only shows what the role can use.
import NotificationBell from '../notifications/NotificationBell';
import FeedbackButton from '../feedback/FeedbackButton';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Logo from '../components/Logo';
import UserAvatar from '../components/UserAvatar';
import { ConfirmDialog } from '../components/Dialog';
import { SignOutButton } from '../components/HeaderButtons';
import LogoutConfirm from '../components/LogoutConfirm';
import { subscribeCollege, subscribePendingRequests, subscribeUnpaidInvoices } from '../firebase/firestoreService';
import Icon from './icons';
import { ADMIN_HOME, ADMIN_NAV, activeNavId, resolveAdminView } from './nav';
import { LeaveGuardContext, Loading, ToastProvider } from './ui';
import { useFirstTour } from '../tour/useFirstTour';
import './admin.css';

const SettingsPanel = lazy(() => import('../settings/SettingsPanel'));
const FirstTour = lazy(() => import('../tour/FirstTour'));

const SCREENS = {
  'ca-overview': lazy(() => import('./college/Overview')),
  'ca-lecturers': lazy(() => import('./college/Lecturers')),
  'ca-students': lazy(() => import('./college/Students')),
  'ca-plan': lazy(() => import('./college/CollegePlan')),
  'ca-courses': lazy(() => import('./college/Courses')),
  'ca-usage': lazy(() => import('./college/Usage')),
  'ca-classes': lazy(() => import('./college/Classes')),
  'ca-activity': lazy(() => import('./college/Activity')),
  'sa-home': lazy(() => import('./super/Overview')),
  'sa-invoices': lazy(() => import('./super/Invoices')),
  'sa-costs': lazy(() => import('./super/AiCosts')),
  'sa-subs': lazy(() => import('./super/Subscriptions')),
  'sa-plans': lazy(() => import('./super/Plans')),
  'sa-payment': lazy(() => import('./super/PaymentSettings')),
  'sa-colleges': lazy(() => import('./super/Colleges')),
  'sa-pilots': lazy(() => import('./super/Pilots')),
  'sa-users': lazy(() => import('./super/Users')),
  'sa-reports': lazy(() => import('./super/Reports')),
  'sa-feedback': lazy(() => import('./super/Feedback')),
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

export default function AdminShell({ role, user, darkMode, theme, language = 'en', onPreferences, onLogout }) {
  const tour = useFirstTour(user, role); // PEER-57
  const [view, setView] = useState(() => {
    try {
      return resolveAdminView(role, sessionStorage.getItem(VIEW_KEY)) || ADMIN_HOME[role];
    } catch {
      return ADMIN_HOME[role];
    }
  });
  const isSuper = role === 'superAdmin';
  const badges = { unpaid: useCount(subscribeUnpaidInvoices, isSuper), requests: useCount(subscribePendingRequests, isSuper) };
  // PEER-52: only an institution in a pilot test adds students by email.
  const collegeId = isSuper ? null : user?.collegeId;
  const [pilot, setPilot] = useState(false);
  useEffect(() => (collegeId ? subscribeCollege(collegeId, (c) => setPilot(c?.pilot === true)) : undefined), [collegeId]);
  const [settingsTab, setSettingsTab] = useState(null); // the open Settings section, or null
  const [leaving, setLeaving] = useState(null); // { message, next }: unsaved changes on this screen
  const [loggingOut, setLoggingOut] = useState(false);

  const leaveGuard = useRef(null);
  const show = (next) => {
    const resolved = resolveAdminView(role, next);
    setView(resolved);
    try {
      sessionStorage.setItem(VIEW_KEY, resolved);
    } catch {
      /* private mode */
    }
    window.scrollTo?.(0, 0);
  };
  const go = (next) => (leaveGuard.current ? setLeaving({ message: leaveGuard.current, next }) : show(next));

  const Screen = SCREENS[view];
  const active = activeNavId(view);

  return (
    <div className="pl-admin" data-theme={darkMode ? 'dark' : 'light'}>
      <LeaveGuardContext.Provider value={leaveGuard}>
      <ToastProvider>
        <header className="top">
          <Logo variant="banner" darkMode={darkMode} height={44} width="auto" />
          <span className="spacer" />
          {/* PEER-44: the same header as students and lecturers: bell, name chip (with the role) and
              Log out. Theme and language are in Profile settings only, not repeated here. */}
          {/* PEER-38: invoices and registrations to check, answers to theirs. */}
          {user?.uid && (
            <NotificationBell uid={user.uid} darkMode={darkMode} onOpen={(link) => link.view === 'admin' && go(link.screen)} onSettings={() => setSettingsTab('notifications')} />
          )}
          {user?.uid && role !== 'superAdmin' && <FeedbackButton darkMode={darkMode} />}
          <UserAvatar user={{ ...user, role: ROLE_LABEL[role] }} darkMode={darkMode} onProfileClick={() => setSettingsTab('profile')} />
          <SignOutButton label="Log out" darkMode={darkMode} onClick={() => setLoggingOut(true)} />
        </header>
        {settingsTab && (
          <Suspense fallback={null}>
            <SettingsPanel user={user} initialTab={settingsTab} theme={theme} language={language} onPreferences={onPreferences} onShowTour={tour.enabled ? () => { setSettingsTab(null); tour.again(); } : null} darkMode={darkMode} onClose={() => setSettingsTab(null)} />
          </Suspense>
        )}
        {tour.show && !settingsTab && (
          <Suspense fallback={null}>
            <FirstTour role={role} darkMode={darkMode} onDone={tour.done} />
          </Suspense>
        )}
        {loggingOut && (
          <LogoutConfirm darkMode={darkMode} onClose={() => setLoggingOut(false)} onConfirm={() => { leaveGuard.current = null; onLogout(); }}>
            {leaveGuard.current ? 'You have unsaved changes on this screen. They are lost if you log out now.' : 'You go back to the sign-in page.'}
          </LogoutConfirm>
        )}
        {leaving && (
          <ConfirmDialog
            title="Leave without saving?"
            confirmLabel="Leave"
            danger
            darkMode={darkMode}
            onClose={() => setLeaving(null)}
            onConfirm={() => { leaveGuard.current = null; setLeaving(null); show(leaving.next); }}
          >
            <p>{leaving.message}</p>
          </ConfirmDialog>
        )}

        <div className="shell">
          <nav className="side" aria-label={`${ROLE_LABEL[role]} menu`}>
            {ADMIN_NAV[role].filter((item) => !item.pilotOnly || pilot).map((item) =>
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
