import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense, Fragment } from 'react';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import Toast from './Toast';
import { noticeType } from './Notice';
import Logo from './Logo';
import UserAvatar from './UserAvatar';
// Heavy panels are code-split: the editor (WorkspacePanel/Drive), Recharts (AnalyticsPanel),
// and the secondary panels load on demand, shrinking the initial bundle.
import { pageBackground } from './authStyles';
const WorkspacePanel = lazy(() => import('./WorkspacePanel'));
const WorkspaceDrive = lazy(() => import('./WorkspaceDrive'));
const AnalyticsPanel = lazy(() => import('./AnalyticsPanel'));
const ReportCard = lazy(() => import('./ReportCard'));
const LecturerComments = lazy(() => import('../feedback/LecturerComments'));
const ProgressPanel = lazy(() => import('../progress/ProgressPanel'));
const LecturerProgress = lazy(() => import('../progress/LecturerProgress'));
const GradeNotice = lazy(() => import('../grading/GradeNotice'));
const GradeOversight = lazy(() => import('../grading/GradeOversight'));
import { isGradeRelease } from '../notifications/notificationLogic';
import { workspaceTitle } from '../utils/workspaceTitle';
const FirstTour = lazy(() => import('../tour/FirstTour'));
// PEER-64: the first-time demo for new students and lecturers.
const WelcomeIntro = lazy(() => import('../onboarding/WelcomeIntro'));
const SpotlightTour = lazy(() => import('../onboarding/SpotlightTour'));
const GettingStarted = lazy(() => import('../onboarding/GettingStarted'));
const EditorTourInvite = lazy(() => import('../onboarding/EditorTourInvite'));
const PracticeEditor = lazy(() => import('../onboarding/PracticeEditor'));
// PEER-71: the ? menu, screen tours and the lecturer's marking tour.
const HelpMenu = lazy(() => import('../onboarding/HelpMenu'));
const TourInvite = lazy(() => import('../onboarding/TourInvite'));
const SettingsPanel = lazy(() => import('../settings/SettingsPanel'));
const ContributionReview = lazy(() => import('../review/ContributionReview'));
const SubmittedText = lazy(() => import('../review/SubmittedText'));
const StoragePanel = lazy(() => import('./StoragePanel'));
const CalendarPanel = lazy(() => import('./CalendarPanel'));
const ReportsPanel = lazy(() => import('./ReportsPanel'));
const CoursesPanel = lazy(() => import('../courses/CoursesPanel'));
const LecturerHome = lazy(() => import('../courses/LecturerHome'));
import NotificationBell from '../notifications/NotificationBell';
import FeedbackButton from '../feedback/FeedbackButton';
import { useFirstTour } from '../tour/useFirstTour';
import { useOnboarding } from '../onboarding/useOnboarding';
import { EDITOR_TOUR, MARKING_TOUR, screenTour, shouldWelcome } from '../onboarding/onboarding';
import { isAnonymous, maskActivity, maskGroup, maskMembers, maskPastes, maskReport, maskSubmission, namerFor } from '../utils/anonymous';
import { MenuButton, SignOutButton } from './HeaderButtons';
import LogoutConfirm from './LogoutConfirm';
import { enrichMembers } from '../utils/scoring';
import { gradeSubmission, writingChecked, writingFromReport } from '../utils/behaviorGrade';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import {
  subscribeGroup,
  subscribeGroupsForUser,
  subscribeGroupMembers,
  subscribeActivity,
  subscribeReportsByGroup,
  getDocumentContent,
  subscribeGradeOverrides,
  addActivity,
  saveGradeOverride,
  clearGradeOverride,
  subscribeInboxForLecturer,
  subscribeSubmissionsForUser,
  updateSubmissionStatus,
  deleteSubmission,
  updateWorkspace,
  deleteWorkspace,
  getWorkspaceFile,
  getGroup,
} from '../firebase/firestoreService';
import { useLocation, useNavigate } from 'react-router-dom';
import { HOME_TAB, backLabel, locationFromSearch, searchFor } from '../utils/dashboardLocation';
import { canDeleteWorkspace, canRenameWorkspace, cleanName, MAX_NAME } from '../utils/ownership';
import { useAuth } from '../context/AuthContext';
import { useThemePreference } from '../hooks/useThemePreference';
import { LANGUAGES } from '../utils/authRole';

const LANGUAGE_KEY = 'peerlytics-language';
import { courseApi } from '../api';
import { isCourseApiReady } from '../courses/courseApi';
import { readPendingJoinCode } from '../courses/joinCode';
import { createWorkspace, recheckWork } from '../api';
import InviteBanner from './InviteBanner';
import { logOut } from '../firebase/authService';
import { createActivityEntry, formatRelativeTime, formatDuration, formatDateTime } from '../utils/workspaceHelpers';
import { isUsable as isAuthorshipUsable } from '../review/contribution';
import { effectiveDeadline } from '../deadlines/effectiveDeadline';
import WorkspacesScreen from './WorkspacesScreen';
import { missingReportMessage } from '../utils/missingReport';
import { useGroupTasks } from '../hooks/useGroupTasks';
import PasteEventList from '../review/PasteEventList';
import { taskCounts } from '../utils/tasks';
import { DEFAULT_RUBRIC } from '../courses/rubric';
import { cleanWordGoal } from '../utils/wordGoal';
import ReleaseGradesBar from '../grading/ReleaseGradesBar';
import { RUBRIC_PARTS, PART_NOTE_MAX, HIDE_NAMES_KEY, cleanPartNotes, gradesReleasedFor, gradingName, partNoteList } from '../grading/grading';

// ─── Sidebar nav icons (small inline SVGs, currentColor) ───
const Svg = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props} />
);
const NavIconProjects = (p) => (
  <Svg {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></Svg>
);
const NavIconAnalytics = (p) => (
  <Svg {...p}><path d="M4 19V5" /><path d="M4 19h16" /><path d="M8 16v-5" /><path d="M12 16V8" /><path d="M16 16v-3" /></Svg>
);
const NavIconStorage = (p) => (
  <Svg {...p}><path d="M3 4h18v6H3z" /><path d="M3 14h18v6H3z" /><path d="M7 7h.01" /><path d="M7 17h.01" /></Svg>
);
const NavIconCalendar = (p) => (
  <Svg {...p}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></Svg>
);
const NavIconCourses = (p) => (
  <Svg {...p}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></Svg>
);
const NavIconFiles = (p) => (
  <Svg {...p}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></Svg>
);
const NavIconEditor = (p) => (
  <Svg {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" /></Svg>
);
const NavIconReport = (p) => (
  <Svg {...p}><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7" /></Svg>
);
const NavIconGrading = (p) => (
  <Svg {...p}><circle cx="12" cy="8" r="6" /><path d="M9 14l-2 6 5-3 5 3-2-6" /></Svg>
);

const PenaltyChip = ({ label }) => (
  <span style={{ padding: '4px 10px', borderRadius: 6, background: 'rgba(231,76,60,0.12)', border: '1px solid rgba(231,76,60,0.35)', fontSize: 11, fontWeight: 600, color: '#e74c3c' }}>
    {label}
  </span>
);

// Exact duration: shows seconds when < 1 min, minutes when < 1 hour, else hours + minutes.
function formatSecondsExact(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}${remS ? ` ${remS} sec` : ''}`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h} hour${h === 1 ? '' : 's'}${remM ? ` ${remM} min` : ''}`;
}

const PeerlyticsDashboard = () => {
  const navigate = useNavigate();
  const { user: currentUser, isLecturer, refreshProfile } = useAuth();
  // PEER-57: the first-time tour (tour_enabled), once per role.
  const tour = useFirstTour(currentUser, isLecturer ? 'lecturer' : 'student');
  // PEER-64: new accounts (and anyone who asks in Settings) get the animated welcome and the
  // spotlight tour instead of the cards; older accounts are not shown it by themselves.
  const onboarding = useOnboarding(currentUser, isLecturer ? 'lecturer' : 'student');
  const [demoStep, setDemoStep] = useState('intro'); // 'intro' | 'spotlight'
  const demoOn = onboarding.enabled && onboarding.isNew;
  // PEER-71: the welcome tour also comes once to students and lecturers whose account is older
  // than ONBOARDING_SINCE (welcomeSeen). A new account that already finished it counts as seen.
  const showDemo = Boolean(currentUser?.uid) && shouldWelcome({ enabled: onboarding.enabled, forced: tour.forced, welcomeSeen: onboarding.welcomeSeen, isNew: onboarding.isNew, tourSeen: !tour.show });
  const finishDemo = () => { tour.done(); onboarding.seeWelcome(); setDemoStep('intro'); };
  // PEER-71: a tour started from the ? menu or the marking invitation: { id, steps, label, onDone }.
  const [helpTour, setHelpTour] = useState(null);
  // PEER-69: the editor walkthrough. Offered once to every student the
  // first time they open a document; the Editor tour button starts it again any time.
  const [editorTour, setEditorTour] = useState(false);
  const [practice, setPractice] = useState(false); // PEER-70: the practice page
  const offerEditorTour = onboarding.enabled && !onboarding.editorTipsSeen && !isLecturer;
  const finishEditorTour = useCallback(() => { setEditorTour(false); onboarding.seeTips(); }, [onboarding]);
  // Shared with every other screen, the editor and the profile settings (hooks/useThemePreference.js).
  const { theme, setTheme, darkMode } = useThemePreference();
  const [gradeOverrides, setGradeOverrides] = useState({});
  const [editingGradeId, setEditingGradeId] = useState(null);
  const [overrideInput, setOverrideInput] = useState('');
  // Mandatory justification a lecturer must give when their grade differs from the AI suggestion.
  const [overrideReasonInput, setOverrideReasonInput] = useState('');
  // PEER-59: a note per rubric part, and grading without names (kept in this browser).
  const [partNotesInput, setPartNotesInput] = useState({});
  const [hideNames, setHideNamesState] = useState(() => {
    try { return localStorage.getItem(HIDE_NAMES_KEY) === 'true'; } catch { return false; }
  });
  const setHideNames = (on) => {
    setHideNamesState(on);
    try { localStorage.setItem(HIDE_NAMES_KEY, on ? 'true' : 'false'); } catch { /* private window */ }
  };
  const [timeCapInput, setTimeCapInput] = useState('');
  const [savingTimeCap, setSavingTimeCap] = useState(false);
  const [expandedGradeId, setExpandedGradeId] = useState(null);
  const [language, setLanguageState] = useState(() => {
    try {
      const saved = localStorage.getItem(LANGUAGE_KEY);
      return LANGUAGES.includes(saved) ? saved : 'en';
    } catch {
      return 'en';
    }
  });
  const setLanguage = useCallback((next) => {
    if (!LANGUAGES.includes(next)) return;
    setLanguageState(next);
    try {
      localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      /* private mode */
    }
  }, []);
  // The theme and language saved in the profile follow the person to every device; they are
  // applied when the profile loads, and a change made here is saved back (savePreferences).
  useEffect(() => {
    if (currentUser?.theme) setTheme(currentUser.theme);
    if (currentUser?.language) setLanguage(currentUser.language);
  }, [currentUser?.uid, currentUser?.theme, currentUser?.language, setTheme, setLanguage]);
  // Someone who came with a class code (join link or sign-up) lands on Modules to use it.
  const [activeTab, setActiveTab] = useState(() => (readPendingJoinCode() ? 'courses' : 'projects'));
  const [showGettingStarted, setShowGettingStarted] = useState(false);
  // PEER-71: what the ? menu offers here. Only tours with something behind them are listed.
  const startMarkingTour = () => { onboarding.seeMarking(); setHelpTour({ id: `marking-${Date.now()}`, steps: MARKING_TOUR, label: 'Marking tour' }); };
  const thisScreen = activeTab === 'editor' ? [] : screenTour(activeTab, isLecturer ? 'lecturer' : 'student');
  const helpItems = [
    ...(thisScreen.length ? [{ id: 'screen', label: 'Tour of this screen', hint: `${thisScreen[0].title}: what each part does`, run: () => setHelpTour({ id: `screen-${activeTab}-${Date.now()}`, steps: thisScreen, label: 'Screen tour' }) }] : []),
    ...(isLecturer ? [{ id: 'marking', label: 'Marking tour', hint: 'From a hand-in to releasing grades', run: startMarkingTour }] : []),
    { id: 'practice', label: 'Editor practice page', hint: 'Try the editor’s tools; nothing is saved', run: () => setPractice(true) },
    { id: 'checklist', label: 'Getting started checklist', hint: 'Review your first steps', run: () => { setActiveTab('projects'); setShowGettingStarted(true); } },
    { id: 'welcome', label: 'Welcome tour', hint: 'The first-time tour again', run: () => { setDemoStep('intro'); tour.again(); } },
  ];
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [availableGroups, setAvailableGroups] = useState([]);
  const [groupCreateName, setGroupCreateName] = useState('');
  const [groupCreateDeadline, setGroupCreateDeadline] = useState('');
  const [groupCreateLoading, setGroupCreateLoading] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  // PEER-43: the sidebar on a phone, closed again whenever the screen changes.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [activeTab]);
  // Real browser network status — drives the offline banner (separate from the manual toggle).
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const [activityLog, setActivityLog] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [rawSubmissionReports, setSubmissionReports] = useState([]);
  const [rechecking, setRechecking] = useState(false);
  const [groupMeta, setGroupMeta] = useState(null);
  // Seed the time-cap input from the workspace (default 60 min) whenever it changes.
  useEffect(() => {
    setTimeCapInput(String(groupMeta?.timeCapMinutes || 60));
  }, [groupMeta?.timeCapMinutes]);
  const [rawMembers, setRawMembers] = useState([]);
  const [settingsTab, setSettingsTab] = useState(null); // the open Settings section, or null
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [wsContextMenu, setWsContextMenu] = useState(null); // { x, y, ws }
  const [confirmDeleteWs, setConfirmDeleteWs] = useState(null); // workspace to delete
  const [renamingWs, setRenamingWs] = useState(null); // { ws, value }
  const renameWorkspace = async () => {
    const name = cleanName(renamingWs?.value);
    if (!name) { pushToast(`A name needs 1 to ${MAX_NAME} characters`); return; }
    try {
      await updateWorkspace(renamingWs.ws.id, { name });
      setRenamingWs(null);
      pushToast('Workspace renamed');
    } catch (err) {
      pushToast(err?.code === 'permission-denied' ? 'Only the workspace owner can rename it' : err.message || 'Rename failed');
    }
  };
  useEffect(() => {
    if (!wsContextMenu) return undefined;
    const close = () => setWsContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [wsContextMenu]);
  // Read-only viewer for a submitted file (lecturer), shown workspace-style.
  const [fileViewer, setFileViewer] = useState(null); // { name, html, text } | null
  const [authorView, setAuthorView] = useState(false); // PEER-40: "Who wrote what" open
  const [gradeNotice, setGradeNotice] = useState(null);
  // Workspace-centric state
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(null);
  // Defined here (after activeWorkspaceId) so it can reference it without a TDZ error.
  const performDeleteWorkspace = useCallback(async (ws) => {
    try {
      await deleteWorkspace(ws.id);
      pushToast?.(`Deleted "${ws.name}"`);
      if (activeWorkspaceId === ws.id) { setActiveWorkspaceId(null); setGroupMeta(null); setActiveTab('projects'); }
    } catch (err) { pushToast?.(err.message || 'Could not delete workspace'); }
    finally { setConfirmDeleteWs(null); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspaceId]);
  const [openFile, setOpenFile] = useState(null);
  // PEER-64: opening a document ticks "Open your group's document" on the getting-started list.
  const openedStep = demoOn && activeTab === 'editor' && Boolean(openFile) && !onboarding.steps.includes('opened');
  useEffect(() => {
    if (openedStep) onboarding.markSteps(['opened']);
  }, [openedStep]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rawSubmissions, setSubmissions] = useState([]);
  // PEER-65: anonymous marking. While a group's work is marked anonymously (handed in, grades not
  // released, the lecturer didn't turn it off), every screen a lecturer marks on gets "Student A" ...
  // from here: submissions, reports, the roster, the activity log and workspace names.
  const groupsById = useMemo(() => {
    const map = new Map(availableGroups.map((g) => [g.id, g]));
    if (groupMeta?.id) map.set(groupMeta.id, { ...map.get(groupMeta.id), ...groupMeta });
    return map;
  }, [availableGroups, groupMeta]);
  const namerOf = useCallback(
    (groupId) => (isLecturer ? namerFor(groupsById.get(groupId)) : (_uid, name) => name),
    [isLecturer, groupsById]
  );
  const anonymousGroup = isLecturer && isAnonymous(groupMeta);
  const submissions = useMemo(
    () => (isLecturer ? rawSubmissions.map((s) => maskSubmission(s, namerOf(s.workspaceId))) : rawSubmissions),
    [rawSubmissions, isLecturer, namerOf]
  );
  const submissionReports = useMemo(
    () => (isLecturer ? rawSubmissionReports.map((r) => maskReport(r, namerOf(r.groupId || r.workspaceId))) : rawSubmissionReports),
    [rawSubmissionReports, isLecturer, namerOf]
  );
  const shownGroups = useMemo(() => (isLecturer ? availableGroups.map(maskGroup) : availableGroups), [availableGroups, isLecturer]);
  const [selectedSubmission, setSelectedSubmission] = useState(null);
  // Fallback document content fetched from documents/{fileId} when a submission/report
  // doesn't carry documentContent (keyed by fileId). Ensures the lecturer's Document
  // View is never blank even if the snapshot copy was empty.
  const [docContentFallback, setDocContentFallback] = useState({});
  const activeGroupId = activeWorkspaceId || (isLecturer ? selectedGroup : currentUser?.groupId || null);

  useEffect(() => {
    if (!activeGroupId) return undefined;
    const unsubGroup = subscribeGroup(activeGroupId, setGroupMeta);
    const unsubMembers = subscribeGroupMembers(activeGroupId, setRawMembers);
    const unsubActivity = subscribeActivity(activeGroupId, (items) => {
      setActivityLog(
        items.map((e) => ({
          ...e,
          time: e.timestamp ? formatRelativeTime(e.timestamp) : e.time || 'just now',
        }))
      );
    });
    const unsubReports = subscribeReportsByGroup(activeGroupId, setSubmissionReports);
    return () => {
      unsubGroup();
      unsubMembers();
      unsubActivity();
      unsubReports();
    };
  }, [activeGroupId, currentUser?.uid]);

  // PEER-59: students may read grades only once released, so listen again when that changes.
  const gradesReleasedHere = groupMeta?.id === activeGroupId ? gradesReleasedFor(groupMeta) : true;
  useEffect(() => {
    if (!activeGroupId) return undefined;
    return subscribeGradeOverrides(activeGroupId, setGradeOverrides);
  }, [activeGroupId, currentUser?.uid, gradesReleasedHere]);

  useEffect(() => {
    const onViewReport = (e) => {
      const { reportId, workspaceId } = e.detail || {};
      if (workspaceId) {
        setActiveWorkspaceId(workspaceId);
        setSelectedGroup(workspaceId);
      }
      const sub = submissions.find((s) => s.reportId === reportId);
      if (sub) setSelectedSubmission(sub);
      setActiveTab(isLecturer ? 'aiReport' : 'storage');
    };
    window.addEventListener('peerlytics:view-report', onViewReport);
    return () => window.removeEventListener('peerlytics:view-report', onViewReport);
  }, [submissions, isLecturer]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const pushToast = useCallback((message, type = noticeType(message)) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => dismissToast(id), type === 'error' ? 8000 : 4000);
  }, [dismissToast]);

  /** Apply a theme or language at once and keep it in the profile. */
  const savePreferences = useCallback((prefs) => {
    if (prefs.theme) setTheme(prefs.theme);
    if (prefs.language) setLanguage(prefs.language);
    if (!currentUser?.uid) return;
    import('../firebase/firestoreService')
      .then(({ updateUserPreferences }) => updateUserPreferences(currentUser.uid, prefs))
      .catch(() => pushToast('Saved on this device only: your profile could not be updated'));
  }, [currentUser?.uid, setTheme, setLanguage, pushToast]);
  const toggleThemeSaved = useCallback(() => savePreferences({ theme: darkMode ? 'light' : 'dark' }), [savePreferences, darkMode]);

  const pushActivity = useCallback(
    (userOrAction, action) => {
      const user = action ? userOrAction : (currentUser?.name || 'User');
      const act = action || userOrAction;
      const wsId = activeWorkspaceId || activeGroupId;
      if (wsId) addActivity(wsId, { user, action: act }).catch(() => {});
      setActivityLog((log) => [createActivityEntry(user, act), ...log.slice(0, 11)]);
    },
    [activeWorkspaceId, activeGroupId, currentUser?.name]
  );

  // PEER-42: the address names the place: tab, open module, workspace and document
  // (utils/dashboardLocation.js). Every move adds a history entry, so the browser's and the
  // phone's Back and Forward buttons work; reloading, Back and Forward read the address and open
  // that place. Before PEER-42 the address was only rewritten, so Back left Peerlytics.
  const location = useLocation();
  const [restored, setRestored] = useState(false);
  const [openCourseId, setOpenCourseId] = useState(null); // the module page open in Modules
  const written = useRef(null); // the address this screen wrote last
  const applying = useRef(false); // opening a place read from the address
  const replaceNext = useRef(false); // the first write after that replaces instead of adding
  const backFrom = useRef(null); // "Back to …" for the next history entry
  useEffect(() => {
    if (!currentUser?.uid) return undefined;
    const search = location.search || '';
    if (restored && search === written.current) return undefined; // our own write
    const place = locationFromSearch(search);
    let cancelled = false;
    applying.current = true;
    const open = async () => {
      if (place.workspaceId) {
        const [group, file] = await Promise.all([
          getGroup(place.workspaceId).catch(() => null),
          place.fileId ? getWorkspaceFile(place.workspaceId, place.fileId).catch(() => null) : null,
        ]);
        if (cancelled) return;
        // A workspace that is gone, or not this user's, falls back to the home screen.
        if (!group) return setActiveTab(HOME_TAB);
        setActiveWorkspaceId(place.workspaceId);
        setSelectedGroup(place.workspaceId);
        setOpenFile(file || null);
        setActiveTab(file ? 'editor' : 'drive');
        return undefined;
      }
      // The first load of the plain address keeps the start tab (a pending join code opens Modules).
      if (!restored && !place.tab) return undefined;
      setActiveTab(place.tab || HOME_TAB);
      setOpenCourseId(place.courseId);
      return undefined;
    };
    open().finally(() => {
      if (cancelled) return;
      applying.current = false;
      written.current = search;
      replaceNext.current = true;
      setRestored(true);
    });
    return () => {
      cancelled = true;
      applying.current = false;
    };
  }, [currentUser?.uid, restored, location.search]);

  // A module page belongs to the Modules tab: leaving the tab closes it, as before PEER-42.
  useEffect(() => {
    if (activeTab !== 'courses' && !applying.current) setOpenCourseId(null);
  }, [activeTab]);

  const placeSearch = searchFor(
    { tab: activeTab, courseId: openCourseId, workspaceId: activeWorkspaceId, fileId: openFile?.id },
    location.search
  );
  useEffect(() => {
    if (!restored || applying.current) return;
    if (placeSearch === (location.search || '')) {
      replaceNext.current = false;
      return;
    }
    const replace = replaceNext.current;
    replaceNext.current = false;
    const backTo = replace ? null : backFrom.current;
    backFrom.current = null;
    written.current = placeSearch;
    navigate({ pathname: location.pathname, search: placeSearch }, { replace, state: backTo ? { backTo } : null });
  }, [restored, placeSearch, location.pathname, location.search, navigate]);

  // "Back to …" after a jump from one area to another (Modules → a workspace, Submitted Work →
  // AI Report, …). The label rides on the history entry, so Back and Forward keep it right.
  const here = useRef({ tab: activeTab, courseId: openCourseId });
  here.current = { tab: activeTab, courseId: openCourseId };
  const markBack = useCallback(() => {
    backFrom.current = backLabel(here.current.tab, { courseId: here.current.courseId });
  }, []);
  const backTo = location.state?.backTo || null;

  /** Where a notification leads (PEER-38). Only links that passed cleanLink() get here. */
  const openNotice = useCallback(async (link, notice) => {
    if (link.view === 'progress') {
      setActiveTab('progress');
      return;
    }
    if (link.view === 'admin') {
      pushToast('Sign out and in again to open your admin screens.');
      return;
    }
    if (link.view === 'course') {
      backFrom.current = backLabel(here.current.tab, { courseId: here.current.courseId }) || 'Back';
      setOpenCourseId(link.courseId);
      setActiveTab('courses');
      return;
    }
    const [group, file] = await Promise.all([
      getGroup(link.groupId).catch(() => null),
      link.fileId ? getWorkspaceFile(link.groupId, link.fileId).catch(() => null) : null,
    ]);
    if (!group) {
      pushToast('That workspace is no longer available to you.');
      return;
    }
    if (isGradeRelease(notice)) {
      setGradeNotice(group);
      return;
    }
    backFrom.current = backLabel(here.current.tab, { courseId: here.current.courseId }) || 'Back';
    setActiveWorkspaceId(link.groupId);
    setSelectedGroup(link.groupId);
    setGroupMeta(group);
    if (link.view === 'submitted') {
      setOpenFile(null);
      setActiveTab('storage');
      return;
    }
    setOpenFile(file || null);
    setActiveTab(file ? 'editor' : 'drive');
  }, [pushToast]);

  const openWorkspace = useCallback((ws) => {
    if (!ws?.id) return;
    markBack();
    setActiveWorkspaceId(ws.id);
    setSelectedGroup(ws.id);
    setGroupMeta(ws);
    setActiveTab('drive');
    setOpenFile(null);
  }, [markBack]);

  const createGroup = async () => {
    if (!currentUser) return;
    if (!groupCreateName.trim()) {
      pushToast('Workspace name is required');
      return;
    }
    if (groupCreateDeadline === null) {
      pushToast('Check the deadline: a date as dd/mm/yyyy and a time as hh:mm.');
      return;
    }
    setGroupCreateLoading(true);
    try {
      const group = await createWorkspace({
        name: groupCreateName.trim(),
        deadline: groupCreateDeadline ? new Date(groupCreateDeadline).toISOString() : null,
      });
      const workspace = { ...group, id: group.id };
      setGroupCreateName('');
      setGroupCreateDeadline('');
      setAvailableGroups((prev) => {
        const map = new Map(prev.map((g) => [g.id, g]));
        map.set(workspace.id, workspace);
        return Array.from(map.values());
      });
      openWorkspace(workspace);
      pushToast('Workspace created — opening your files');
      pushActivity(currentUser.name, `created workspace ${group.name}`);
    } catch (err) {
      pushToast(err.message || 'Could not create workspace');
    } finally {
      setGroupCreateLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser?.uid) return undefined;
    const unsub = subscribeGroupsForUser(currentUser.uid, setAvailableGroups);
    return unsub;
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!isLecturer || selectedGroup || !availableGroups.length) return;
    setSelectedGroup(availableGroups[0].id);
  }, [isLecturer, selectedGroup, availableGroups]);

  // Keyed by the joined ids, so the same workspaces in a new array don't subscribe again.
  const lecturerWorkspaceKey = availableGroups
    .filter((g) => (g.lecturerIds || []).includes(currentUser?.uid))
    .map((g) => g.id)
    .join(',');
  const lecturerWorkspaceIds = useMemo(() => (lecturerWorkspaceKey ? lecturerWorkspaceKey.split(',') : []), [lecturerWorkspaceKey]);

  // Submissions subscription
  useEffect(() => {
    if (!currentUser?.uid) return undefined;
    const unsub = isLecturer
      ? subscribeInboxForLecturer(currentUser.uid, lecturerWorkspaceIds, setSubmissions)
      : subscribeSubmissionsForUser(currentUser.uid, setSubmissions);
    return unsub;
  }, [currentUser?.uid, isLecturer, lecturerWorkspaceIds]);

  const workspaceSubmissions = useMemo(
    () => (activeGroupId ? submissions.filter((s) => s.workspaceId === activeGroupId) : submissions),
    [submissions, activeGroupId]
  );

  const sortedSubmissions = useMemo(() => {
    return [...submissions].sort((a, b) => {
      const ta = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const tb = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
      return tb - ta;
    });
  }, [submissions]);

  const workspaceReports = useMemo(
    () =>
      activeGroupId
        ? submissionReports.filter((r) => r.groupId === activeGroupId || r.workspaceId === activeGroupId)
        : submissionReports,
    [submissionReports, activeGroupId]
  );

  const effectiveLecturerSubmission = useMemo(() => {
    if (!isLecturer) return selectedSubmission;
    if (selectedSubmission && selectedSubmission.workspaceId === activeGroupId) return selectedSubmission;
    const wsSub = workspaceSubmissions[0];
    if (wsSub) return wsSub;
    if (workspaceReports[0]) {
      return {
        id: `auto-${workspaceReports[0].id}`,
        fileId: workspaceReports[0].fileId,
        reportId: workspaceReports[0].id,
        workspaceId: activeGroupId,
        status: 'submitted',
        fileName: workspaceReports[0].meta?.fileName || workspaceReports[0].fileName,
        submittedAt: workspaceReports[0].submittedAt || workspaceReports[0].updatedAt,
      };
    }
    return null;
  }, [isLecturer, selectedSubmission, workspaceSubmissions, workspaceReports, activeGroupId]);

  const lecturerToolsUnlocked = isLecturer && Boolean(
    effectiveLecturerSubmission ||
    workspaceReports.length > 0 ||
    workspaceSubmissions.length > 0 ||
    (groupMeta?.submittedToLecturers && currentUser?.uid && groupMeta.submittedToLecturers.includes(currentUser.uid))
  );
  // PEER-43: the group's tasks (a lecturer may read them once the work is handed in to them).
  const groupTasks = useGroupTasks(activeGroupId, !isLecturer || Boolean(currentUser?.uid && groupMeta?.submittedToLecturers?.includes(currentUser.uid)));

  const displayReports = useMemo(() => {
    if (!isLecturer) return submissionReports;
    const sub = effectiveLecturerSubmission;
    if (!sub) return workspaceReports.length ? [workspaceReports[0]] : [];
    // Scope to THIS submission's file so marking/analysis are per-file, never mixed.
    if (sub.reportId) {
      const byId = workspaceReports.filter((r) => r.id === sub.reportId);
      if (byId.length) return byId;
    }
    const fid = sub.fileId || sub.folderId;
    if (fid) {
      const byFile = workspaceReports.filter((r) => (r.fileId || r.meta?.fileId) === fid);
      if (byFile.length) return byFile;
    }
    // Last resort: the single newest report (not the whole list).
    return workspaceReports.length ? [workspaceReports[0]] : [];
  }, [isLecturer, effectiveLecturerSubmission, submissionReports, workspaceReports]);

  // Fallback: if the selected submission/report carries no documentContent, fetch the
  // live document text from documents/{fileId} so the lecturer's Document View isn't blank.
  useEffect(() => {
    if (!isLecturer || !lecturerToolsUnlocked) return;
    const sub = effectiveLecturerSubmission;
    const r0 = displayReports[0] || workspaceReports[0];
    const fileId = sub?.fileId || r0?.fileId || r0?.documentId;
    if (!fileId || docContentFallback[fileId] !== undefined) return;
    const hasContent =
      sub?.documentContent?.html || sub?.documentContent?.text ||
      r0?.documentContent?.html || r0?.documentContent?.text;
    if (hasContent) return;
    getDocumentContent(fileId)
      .then((d) => setDocContentFallback((m) => ({ ...m, [fileId]: d || null })))
      .catch(() => setDocContentFallback((m) => ({ ...m, [fileId]: null })));
  }, [isLecturer, lecturerToolsUnlocked, effectiveLecturerSubmission, displayReports, workspaceReports, docContentFallback]);

  // Resolved document content for the lecturer view (snapshot first, live fallback second).
  const lecturerDocContent = useMemo(() => {
    const sub = effectiveLecturerSubmission;
    const r0 = displayReports[0] || workspaceReports[0];
    // The REAL stored submission (from the inbox) carries documentContent — including the
    // combined contents of a FOLDER submission. effectiveLecturerSubmission can be a
    // synthetic object built from a report, so resolve the stored one by reportId/file/folder.
    const stored = workspaceSubmissions.find(
      (s) =>
        (sub?.reportId && s.reportId === sub.reportId) ||
        (sub?.id && s.id === sub.id) ||
        (sub?.fileId && (s.fileId === sub.fileId || s.folderId === sub.fileId)) ||
        (sub?.folderId && s.folderId === sub.folderId)
    ) || null;
    const fileId = sub?.fileId || r0?.fileId || r0?.documentId;
    const fb = fileId ? docContentFallback[fileId] : null;
    // PEER-40: who wrote what is only shown with the HTML it was counted on, from the same copy.
    const frozen = [stored, sub, r0].find((x) => x?.documentContent?.html);
    return {
      html: stored?.documentContent?.html || sub?.documentContent?.html || r0?.documentContent?.html || fb?.html || '',
      text: stored?.documentContent?.text || sub?.documentContent?.text || r0?.documentContent?.text || fb?.text || '',
      authorship: isAuthorshipUsable(frozen?.authorship) ? frozen.authorship : null,
      authorHtml: frozen?.documentContent?.html || '',
      references: frozen?.references || null,
      sections: frozen?.sections || [],
      pasteEvents: frozen?.pasteEvents || r0?.pasteEvents || [],
    };
  }, [effectiveLecturerSubmission, displayReports, workspaceReports, docContentFallback, workspaceSubmissions]);
  const lecturerPasteEvents = useMemo(() => maskPastes(lecturerDocContent.pasteEvents, namerOf(activeGroupId)),
    [lecturerDocContent.pasteEvents, namerOf, activeGroupId]);

  useEffect(() => {
    if (!isLecturer || !activeGroupId) return;
    if (selectedSubmission?.workspaceId === activeGroupId) return;
    if (workspaceSubmissions.length > 0) {
      setSelectedSubmission(workspaceSubmissions[0]);
      return;
    }
    if (workspaceReports.length > 0) {
      const r = workspaceReports[0];
      setSelectedSubmission({
        id: `auto-${r.id}`,
        fileId: r.fileId,
        reportId: r.id,
        workspaceId: activeGroupId,
        status: 'submitted',
        fileName: r.meta?.fileName,
        submittedAt: r.submittedAt || r.updatedAt,
      });
    }
  }, [isLecturer, activeGroupId, selectedSubmission?.workspaceId, workspaceSubmissions, workspaceReports]);

  const translations = {
    en: {
      signIn: 'Sign In',
      email: 'Email',
      password: 'Password',
      login: 'Login',
      logout: 'Log out',
      dashboard: 'Dashboard',
      workspace: 'My Workspace',
      groups: 'Groups',
      settings: 'Settings',
      toggleDark: 'Dark Mode',
      language: 'Language',
      student: 'Student',
      lecturer: 'Lecturer',
      switchRole: 'Switch Role',
      contribution: 'Contribution',
      aiReport: 'AI Report',
      progress: 'My progress',
      classProgress: 'Class progress',
      grading: 'Grading',
      reports: 'Reports',
      offline: 'Offline Mode',
      sync: 'Sync Changes',
      projects: 'Workspaces',
      courses: 'Modules',
      notAvailableYet: 'Not available yet',
      analytics: 'Analytics',
      analysis: 'Analysis',
      storage: 'Submitted Work',
      calendar: 'Calendar',
      files: 'Files',
      analyticsTools: 'Review & grading',
      online: 'Online',
    },
    dz: {
      signIn: 'ནང་བསྐྱོད།',
      email: 'ཐུགས་རིས་',
      password: 'གསང་ཆ',
      login: 'དོན་ལྡན།',
      logout: 'ཕྱིར་འབུད།',
      dashboard: 'ཙེམ་ཕང་།',
      workspace: 'ངེ་ཚུ་ས་མཐུན།',
      groups: 'ཚོ་གྲུབ།',
      settings: 'སྲིད་དེབ།',
      toggleDark: 'སྲིད་ཞིབ།',
      language: 'སྐད་རིགས།',
      student: 'སྦེད་ཆེན།',
      lecturer: 'སློབ་དཔོན།',
      switchRole: 'རོལ་རིས།',
      contribution: 'རྒྱབ་སྐུལ།',
      aiReport: 'AI སྙན་ཞུ།',
      progress: 'ངའི་ ཡར་འཕེལ།',
      classProgress: 'སློབ་ཚན་གྱི་ ཡར་འཕེལ།',
      grading: 'སྐུགས་འགྲེལ།',
      reports: 'སྙན་ཞུ་ཚུ།',
      offline: 'འབྲེལ་མེད།',
      sync: 'མཐུན་སྒྲིགས།',
      projects: 'ལས་འགུལ།',
      courses: 'སློབ་ཚན།',
      notAvailableYet: 'ད་ལྟོ་ཚུན་ མིན་འདུག',
      analytics: 'དབྱེ་ཞིབ།',
      analysis: 'དབྱེ་ཞིབ།',
      storage: 'བཙུགས་པའི་ལཱ།',
      calendar: 'ཟླ་ཐོ།',
      files: 'ཡིག་ཆ།',
      analyticsTools: 'དབྱེ་ཞིབ་ལག་ཆས།',
      online: 'འབྲེལ་ཐོག',
    }
  };

  const t = (key) => translations[language][key] || key;

  // Grading lives in ../utils/behaviorGrade (writing quality − conservative behavioural
  // penalties). Contribution roster/ranking/free-rider logic lives in ../utils/scoring
  // and is applied via enrichMembers.

  // PEER-65: the roster with labels while marked anonymously; ids stay, so grades still match.
  const allMembers = useMemo(
    // Sorted by label, so the order (often by name or joining) gives nobody away.
    () => (anonymousGroup
      ? maskMembers(rawMembers, namerOf(groupMeta?.id)).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }))
      : rawMembers),
    [rawMembers, anonymousGroup, namerOf, groupMeta?.id]
  );

  useEffect(() => {
    const tick = setInterval(() => {
      setActivityLog((log) =>
        log.map((e) => (e.timestamp ? { ...e, time: formatRelativeTime(e.timestamp) } : e))
      );
    }, 30000);
    return () => clearInterval(tick);
  }, []);

  // Only fall back to a synthetic self-member for STUDENTS (so a lecturer is never
  // charted as a member of their own workspace). Lecturers start from the real roster.
  const membersForEnrich = allMembers.length
    ? allMembers
    : (isLecturer ? [] : [{ id: 'self', name: currentUser?.name, edits: 0, timeSpent: 0, taskCompletion: 0, difficulty: 1 }]);
  // PEER-43: task completion is the real share of each person's own tasks (utils/tasks.js). Before,
  // it was a counter that rose 2 points with any activity, so it said nothing about tasks.
  const groupMembers = enrichMembers(membersForEnrich.map((m) => {
    const { assigned, done } = taskCounts(groupTasks, m.uid || (m.id === 'self' ? currentUser?.uid : m.id));
    return { ...m, taskCompletion: assigned ? Math.round((done / assigned) * 100) : 0, tasksAssigned: assigned, tasksDone: done };
  }));

  // Lecturers are read-only viewers — exclude them from all analytics, charts, and grading.
  // A member is treated as a lecturer if: uid in lecturerIds, role says lecturer, not in
  // memberIds (students live in memberIds), or it's the current user while they're a lecturer.
  const lecturerIdSet = useMemo(() => new Set(groupMeta?.lecturerIds || []), [groupMeta?.lecturerIds]);
  const studentMembers = useMemo(
    () =>
      groupMembers.filter((m) => {
        const id = m.uid || m.id;
        const role = String(m.role || '').toLowerCase();
        // Exclude only on POSITIVE lecturer signals. Do NOT exclude merely because an
        // id is absent from memberIds — that was too aggressive and emptied the roster
        // when analytics-member doc ids didn't line up with the group's memberIds.
        if (role.includes('lecturer')) return false;
        if (lecturerIdSet.has(id)) return false;
        // The viewing lecturer must never appear as a student in their own charts.
        if (isLecturer && (id === currentUser?.uid || (m.name && m.name === currentUser?.name))) return false;
        return true;
      }),
    [groupMembers, lecturerIdSet, isLecturer, currentUser?.uid, currentUser?.name]
  );

  // Behavioural + writing-quality grade for one member (spec model). Uses the submission
  // report's writing sub-scores (document-level) plus this member's own behaviour signals.
  // For a locked submission these inputs come from the frozen snapshot, so the output is
  // itself a static snapshot (no live recomputation).
  const behaviorGradeFor = useCallback((member) => {
    const report =
      displayReports.find((r) => r.userId === (member.id || member.uid)) ||
      displayReports[0] || workspaceReports[0] || null;

    // Look up attribution by uid, then by name (version-history attribution may key by
    // display name when no uid is available).
    const attrMap = report?.authorAttribution || {};
    const nameKey = `name:${String(member.name || member.fullName || '').trim().toLowerCase()}`;
    const attribution = attrMap[member.id || member.uid] || attrMap[nameKey] || null;

    // time_spent in SECONDS (member.timeSpent is tracked in minutes).
    const timeSpentSeconds = Math.round((member.timeSpent || 0) * 60);
    const editCount = member.edits || 0;

    // paste_percentage (0–100): share of this member's edits that were large pastes.
    // Falls back to 0 when we have no paste signal for them.
    const largePastes = attribution?.largePasteCount || 0;
    const pastePercentage = editCount > 0 ? Math.min(100, Math.round((largePastes / editCount) * 100)) : 0;

    // ai_probability (0–1): document AI likelihood scaled by this member's attributed share.
    const docAi = (report?.scores?.aiUsageScore ?? 0) / 100;
    const aiShare = (attribution?.aiShare ?? 0) / 100;
    const aiProbability = docAi * aiShare;

    return gradeSubmission({
      writing: writingFromReport(report),
      timeSpentSeconds,
      editCount,
      pastePercentage,
      aiProbability,
      timeCapMinutes: groupMeta?.timeCapMinutes || 60,
      // PEER-43: their own tasks done by the deadline, weighted as the assignment says.
      tasks: taskCounts(groupTasks, member.id || member.uid),
      tasksWeight: groupMeta?.rubric?.tasks ?? DEFAULT_RUBRIC.tasks,
    });
  }, [displayReports, workspaceReports, groupMeta?.timeCapMinutes, groupMeta?.rubric?.tasks, groupTasks]);

  // Null when the writing was not analysed: the lecturer grades by hand, with nothing suggested.
  const canSuggestGrade = writingChecked(displayReports[0] || workspaceReports[0]);
  const getSuggestedGrade = (member) => (canSuggestGrade ? behaviorGradeFor(member).recommendedScore : null);

  // Grade shown on the AI Report — uses the SAME behaviour grader as the Grading tab so
  // the two views never disagree. Resolves the report's author to a member (for their
  // time/edits) and falls back to a report-only member when no roster entry exists.
  const gradeForReport = useCallback((report) => {
    if (!writingChecked(report)) return null;
    const uid = report.userId || report.meta?.userId;
    const member =
      groupMembers.find((m) => (m.id || m.uid) === uid) ||
      { id: uid, uid, timeSpent: 0, edits: report.audit?.versionCount || 0 };
    return behaviorGradeFor(member).recommendedScore;
  }, [groupMembers, behaviorGradeFor]);

  const getDisplayGrade = (member) => {
    if (gradeOverrides[member.id] !== undefined) return gradeOverrides[member.id];
    return getSuggestedGrade(member);
  };

  // One more AI check of the same text, for example after the service was down.
  const recheck = async (report) => {
    setRechecking(true);
    try {
      const { report: fresh } = await recheckWork(report.groupId, report.id);
      setSelectedSubmission((s) => (s?.reportId === report.id ? { ...s, reportId: fresh.id } : s));
      pushToast('Checked again. The new report is shown.');
    } catch (err) {
      pushToast(err.message);
    } finally {
      setRechecking(false);
    }
  };

  const startGradeOverride = (member) => {
    setEditingGradeId(member.id);
    setOverrideInput(String(getDisplayGrade(member) ?? ''));
    // Pre-fill any existing reason so editing an override doesn't wipe its justification.
    const existing = gradeOverrides.__records?.[member.id];
    setOverrideReasonInput(existing?.overrideReason || '');
    setPartNotesInput(cleanPartNotes(existing?.partNotes));
  };

  const saveGradeOverrideHandler = async (memberId) => {
    const parsed = parseInt(overrideInput, 10);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 10 || !activeGroupId) {
      pushToast('Enter a grade between 0 and 10');
      return;
    }
    const member = groupMembers.find((m) => m.id === memberId) || { id: memberId };
    const suggested = getSuggestedGrade(member);
    const isOverride = suggested != null && Number(parsed) !== Number(suggested);
    // Fairness rule: any grade that differs from the AI suggestion REQUIRES a written reason.
    // This is the accountability trail that addresses unfair/unexplained grading.
    if (isOverride && !overrideReasonInput.trim()) {
      pushToast('A reason is required when changing the suggested grade');
      return;
    }
    await saveGradeOverride(activeGroupId, memberId, parsed, {
      suggestedGrade: suggested,
      reason: overrideReasonInput.trim(),
      lecturerId: currentUser?.uid || null,
      lecturerName: currentUser?.name || currentUser?.displayName || '',
      partNotes: partNotesInput,
    });
    pushToast(isOverride ? 'Grade override saved with reason' : 'Grade saved');
    onboarding.markSteps(['graded']);
    setEditingGradeId(null);
    setOverrideInput('');
    setOverrideReasonInput('');
    setPartNotesInput({});
  };

  const clearGradeOverrideHandler = async (memberId) => {
    if (activeGroupId) await clearGradeOverride(activeGroupId, memberId);
    setEditingGradeId(null);
    pushToast(canSuggestGrade ? 'Override cleared — using AI suggestion' : 'Grade cleared');
  };

  const performLogout = async () => {
    setShowLogoutConfirm(false);
    window.dispatchEvent(new Event('peerlytics:flush'));
    await new Promise((r) => setTimeout(r, 400));
    // Reset workspace state before logout so it doesn't bleed into next session
    setActiveWorkspaceId(null);
    setSelectedGroup(null);
    setAvailableGroups([]);
    setOpenFile(null);
    setSelectedSubmission(null);
    await logOut();
    navigate('/login');
  };

  if (!currentUser) return null;

  return (
   <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', color: darkMode ? '#9a9a9a' : '#666' }}>Loading…</div>}>
    <div style={{
      background: pageBackground(darkMode),
      color: darkMode ? '#ededed' : '#1a2e24',
      minHeight: '100vh',
      fontFamily: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
      transition: 'background 0.3s',
    }}>
      {/* Network status banner — only when the browser reports offline */}
      {!isOnline && (
        <div className="pl-fade-in" style={{
          position: 'sticky', top: 0, zIndex: 300, textAlign: 'center',
          background: '#e67e22', color: '#fff', fontSize: 13, fontWeight: 600,
          padding: '8px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}>
          <span className="pl-pulse" style={{ width: 8, height: 8, borderRadius: '50%', background: '#fff', display: 'inline-block' }} />
          You're offline — changes are saved locally and will sync when the connection returns.
        </div>
      )}
      <InviteBanner darkMode={darkMode} />
      {/* NAVBAR */}
      <div className="pl-header" style={{
        background: darkMode ? 'rgba(13, 13, 13, 0.92)' : 'rgba(255, 255, 255, 0.98)',
        backdropFilter: 'blur(10px)',
        borderBottom: `1px solid ${darkMode ? '#2e2e2e' : '#dce5e0'}`,
        boxShadow: darkMode ? 'none' : '0 1px 0 rgba(45, 74, 62, 0.06)',
        padding: '12px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <MenuButton open={navOpen} onToggle={() => setNavOpen((o) => !o)} darkMode={darkMode} />
          <span className="pl-header-logo"><Logo variant="banner" darkMode={darkMode} height={44} width="auto" /></span>
        </div>

        <div className="pl-header-actions" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {/* PEER-44: theme and language live in Profile settings only (the avatar), not here too. */}

          {/* PEER-71: help and tours for the screen that is open */}
          {onboarding.enabled && currentUser?.uid && (
            <Suspense fallback={null}>
              <HelpMenu darkMode={darkMode} items={helpItems} />
            </Suspense>
          )}
          {/* Notifications (PEER-38) */}
          {currentUser?.uid && <span data-tour="header-bell" style={{ display: 'inline-flex' }}><NotificationBell uid={currentUser.uid} darkMode={darkMode} onOpen={openNotice} onSettings={() => setSettingsTab('notifications')} /></span>}
          {/* PEER-54: feedback to the Peerlytics team */}
          {currentUser?.uid && <FeedbackButton darkMode={darkMode} />}

          <span data-tour="header-avatar" style={{ display: 'inline-flex' }}>
            <UserAvatar
              user={currentUser}
              onProfileClick={() => setSettingsTab('profile')}
              darkMode={darkMode}
            />
          </span>

          <SignOutButton label={t('logout')} darkMode={darkMode} onClick={() => setShowLogoutConfirm(true)} />
        </div>
      </div>

      {/* LOGOUT CONFIRMATION */}
      {showLogoutConfirm && (
        <LogoutConfirm darkMode={darkMode} onClose={() => setShowLogoutConfirm(false)} onConfirm={performLogout}>
          You go back to the sign-in page. Any unsaved changes are saved first.
        </LogoutConfirm>
      )}

      {/* WORKSPACE RIGHT-CLICK MENU */}
      {wsContextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed', top: wsContextMenu.y, left: wsContextMenu.x, zIndex: 1100,
            background: darkMode ? '#1c1c1c' : '#fff', border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
            borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.25)', padding: 6, minWidth: 160,
          }}
        >
          <button type="button"
            onClick={() => { openWorkspace(wsContextMenu.ws); setWsContextMenu(null); }}
            style={{ display: 'block', width: '100%', background: 'none', border: 'none', padding: '7px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13, textAlign: 'left', color: darkMode ? '#ededed' : '#1a1a1a' }}>
            Open
          </button>
          {canRenameWorkspace(currentUser?.uid, wsContextMenu.ws) && (
            <button type="button"
              onClick={() => { const ws = wsContextMenu.ws; setWsContextMenu(null); setRenamingWs({ ws, value: ws.name || '' }); }}
              style={{ display: 'block', width: '100%', background: 'none', border: 'none', padding: '7px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13, textAlign: 'left', color: darkMode ? '#ededed' : '#1a1a1a' }}>
              Rename
            </button>
          )}
          {canDeleteWorkspace(currentUser?.uid, wsContextMenu.ws) && (
            <button type="button"
              onClick={() => { const ws = wsContextMenu.ws; setWsContextMenu(null); setConfirmDeleteWs(ws); }}
              style={{ display: 'block', width: '100%', background: 'none', border: 'none', padding: '7px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13, textAlign: 'left', color: '#e74c3c' }}>
              Delete workspace
            </button>
          )}
        </div>
      )}

      {/* WORKSPACE DELETE CONFIRM (Enter = delete, Esc = cancel) */}
      {confirmDeleteWs && (
        <div onClick={() => setConfirmDeleteWs(null)} className="pl-fade-in"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div onClick={(e) => e.stopPropagation()} className="pl-modal-enter"
            tabIndex={-1}
            ref={(el) => el && el.focus()}
            onKeyDown={(e) => { if (e.key === 'Enter') performDeleteWorkspace(confirmDeleteWs); else if (e.key === 'Escape') setConfirmDeleteWs(null); }}
            style={{ background: darkMode ? '#1a1a1a' : '#fff', color: darkMode ? '#ededed' : '#1a1a1a', border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 12, padding: 24, width: 360, maxWidth: '90vw', boxShadow: '0 20px 60px rgba(0,0,0,0.45)', outline: 'none' }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Delete workspace?</div>
            <div style={{ fontSize: 13, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 20 }}>
              <strong>“{confirmDeleteWs.name}”</strong> and all its files will be permanently deleted. This cannot be undone.
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setConfirmDeleteWs(null)}
                style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#d0d0d0'}`, background: 'transparent', color: darkMode ? '#ededed' : '#1a1a1a', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Cancel <span style={{ opacity: 0.6, fontSize: 11 }}>Esc</span>
              </button>
              <button type="button" onClick={() => performDeleteWorkspace(confirmDeleteWs)}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#e74c3c', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                Delete <span style={{ opacity: 0.7, fontSize: 11 }}>↵</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WORKSPACE RENAME (owner only; firestore.rules enforces it) */}
      {renamingWs && (
        <div onClick={() => setRenamingWs(null)} className="pl-fade-in"
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); renameWorkspace(); }} className="pl-modal-enter"
            onKeyDown={(e) => { if (e.key === 'Escape') setRenamingWs(null); }}
            style={{ background: darkMode ? '#1a1a1a' : '#fff', color: darkMode ? '#ededed' : '#1a1a1a', border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 12, padding: 24, width: 360, maxWidth: '90vw', boxShadow: '0 20px 60px rgba(0,0,0,0.45)' }}>
            <label htmlFor="ws-rename" style={{ display: 'block', fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Rename workspace</label>
            <input id="ws-rename" autoFocus maxLength={MAX_NAME} value={renamingWs.value}
              onChange={(e) => setRenamingWs((r) => ({ ...r, value: e.target.value }))}
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#d0d0d0'}`, background: darkMode ? '#121212' : '#fff', color: 'inherit', fontSize: 14, marginBottom: 18 }} />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setRenamingWs(null)}
                style={{ padding: '8px 16px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#d0d0d0'}`, background: 'transparent', color: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="submit"
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#1D9E75', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                Rename
              </button>
            </div>
          </form>
        </div>
      )}

      {/* READ-ONLY FILE VIEWER (workspace-style) */}
      {gradeNotice && <Suspense fallback={<p role="status">Loading grade…</p>}>
        <GradeNotice group={gradeNotice} uid={currentUser?.uid} darkMode={darkMode} onClose={() => setGradeNotice(null)}
          onProgress={() => { setGradeNotice(null); markBack(); setActiveTab('progress'); }} />
      </Suspense>}
      {authorView && isLecturer && lecturerDocContent.authorship && (
        <Suspense fallback={null}>
          <ContributionReview
            authorship={lecturerDocContent.authorship}
            html={lecturerDocContent.authorHtml}
            sections={lecturerDocContent.sections}
            pasteEvents={lecturerPasteEvents}
            title={effectiveLecturerSubmission?.fileName || effectiveLecturerSubmission?.folderName || 'Submission'}
            subtitle={effectiveLecturerSubmission?.submittedAt ? `Handed in ${formatDateTime(effectiveLecturerSubmission.submittedAt)}` : null}
            darkMode={darkMode}
            onClose={() => setAuthorView(false)}
          />
        </Suspense>
      )}

      {fileViewer && (
        <div
          onClick={() => setFileViewer(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 24 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: darkMode ? '#1a1a1a' : '#fff', borderRadius: 12,
              border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
              width: 'min(900px, 95vw)', maxHeight: '90vh', display: 'flex', flexDirection: 'column',
              boxShadow: '0 20px 60px rgba(0,0,0,0.45)', overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}` }}>
              <div style={{ fontWeight: 700, fontSize: 15, color: darkMode ? '#ededed' : '#1a1a1a' }}>
                {fileViewer.name} <span style={{ fontSize: 12, fontWeight: 500, color: darkMode ? '#9a9a9a' : '#888' }}>· View only</span>
              </div>
              <button type="button" onClick={() => setFileViewer(null)} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: darkMode ? '#9a9a9a' : '#666' }}>✕</button>
            </div>
            {/* Google-Docs-style page, matching the workspace editor look */}
            <div style={{ background: darkMode ? '#0d0d0d' : '#f3f4f7', padding: '24px', overflowY: 'auto', flex: 1 }}>
              <div style={{
                background: '#fff', color: '#1a1a1a', margin: '0 auto', maxWidth: 720,
                minHeight: 400, padding: '64px 72px', borderRadius: 2,
                boxShadow: '0 1px 4px rgba(0,0,0,0.15)',
                fontFamily: '"Times New Roman", Times, serif', fontSize: 15, lineHeight: 1.8,
              }}>
                {fileViewer.html
                  ? <Suspense fallback={null}><SubmittedText html={fileViewer.html} references={fileViewer.references} /></Suspense>
                  : fileViewer.text
                    ? <div style={{ whiteSpace: 'pre-wrap' }}>{fileViewer.text}</div>
                    : <div style={{ color: '#888', textAlign: 'center', padding: 40 }}>No file content was captured with this submission.</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MAIN LAYOUT */}
      <div style={{ display: 'flex', height: 'calc(100vh - 65px)' }}>
        <div className={`pl-nav-backdrop ${navOpen ? 'pl-nav-backdrop-open' : ''}`} onClick={() => setNavOpen(false)} aria-hidden="true" />
        {/* SIDEBAR */}
        <aside onClick={(e) => { if (e.target.closest('button')) setNavOpen(false); }} className={`pl-sidebar ${navOpen ? 'pl-sidebar-open' : ''} w-[220px] shrink-0 overflow-y-auto p-3 flex flex-col gap-1 backdrop-blur-md border-r ${
          darkMode ? 'bg-[#202020] border-[#333333]' : 'bg-white border-slate-200 shadow-[2px_0_12px_rgba(45,74,62,0.04)]'
        }`}>
          {/* Main nav — spec: Projects · Analytics · Storage · Calendar */}
          {[
            { id: 'projects', label: t('projects'), icon: NavIconProjects },
            // Courses (step 1.7) stays visible but marked until the course API exists.
            { id: 'courses', label: t('courses'), icon: NavIconCourses, note: isCourseApiReady(courseApi) ? null : t('notAvailableYet') },
            // Analytics is not in the main nav: students don't get it at all, and for
            // lecturers it lives in "Analytics Tools" as "Analysis".
            { id: 'storage', label: t('storage'), icon: NavIconStorage },
            // Students can view their own AI report; lecturers use the review screen instead.
            ...(isLecturer ? [] : [{ id: 'aiReport', label: t('aiReport'), icon: NavIconReport }]),
            // PEER-57: a student's own numbers across all their workspaces.
            { id: 'progress', label: isLecturer ? t('classProgress') : t('progress'), icon: NavIconAnalytics },
            { id: 'calendar', label: t('calendar'), icon: NavIconCalendar },
          ].map(item => {
            const unread = item.id === 'storage' ? submissions.filter(s => !s.reviewedAt).length : 0;
            const isActive = activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={`nav-${item.id}`}
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'projects') { setActiveWorkspaceId(null); setOpenFile(null); }
                  // PEER-42: Modules in the sidebar opens the list, also from inside a module.
                  if (item.id === 'courses') setOpenCourseId(null);
                }}
                className={`group w-full px-3 py-2.5 rounded-lg text-[13px] text-left flex items-center gap-2.5 transition active:scale-[0.98] ${
                  isActive
                    ? 'bg-brand-gradient text-white font-bold shadow-soft'
                    : darkMode
                      ? 'text-ink-400 hover:text-ink-100 hover:bg-white/5 font-medium'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0 transition-transform group-hover:scale-110" />
                {item.note ? (
                  <span className="min-w-0 leading-tight">
                    <span className="block">{item.label}</span>
                    <span className={`block text-[10px] font-semibold ${
                      isActive ? 'text-white/90' : darkMode ? 'text-amber-200' : 'text-amber-800'
                    }`}>{item.note}</span>
                  </span>
                ) : (
                  <span>{item.label}</span>
                )}
                {unread > 0 && (
                  <span className="ml-auto bg-rose-500 text-white rounded-full text-[10px] px-2 py-0.5 font-bold ring-2 ring-rose-500/30 animate-pulse">
                    {unread}
                  </span>
                )}
              </button>
            );
          })}

          {/* Active workspace section */}
          {activeWorkspaceId && groupMeta && ['drive', 'editor'].includes(activeTab) && (
            <div className="mt-3">
              <div className={`px-3 py-2.5 rounded-lg border-l-[3px] border-brand-500 mb-1.5 ${
                darkMode ? 'bg-brand-500/10' : 'bg-brand-50'
              }`}>
                <div className={`text-xs font-bold ${darkMode ? 'text-ink-100' : 'text-slate-900'}`}>{workspaceTitle(groupMeta)}</div>
              </div>
              {[
                { id: 'drive', label: t('files'), icon: NavIconFiles },
                // PEER-43: the open document only; with none open there was a second, greyed "Files".
                ...(openFile ? [{ id: 'editor', label: openFile.name, icon: NavIconEditor }] : []),
              ].map(item => {
                const isActive = activeTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={() => !item.disabled && setActiveTab(item.id)}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs text-left flex items-center gap-2 overflow-hidden transition ${
                      item.disabled
                        ? darkMode ? 'text-ink-700 cursor-default' : 'text-slate-300 cursor-default'
                        : isActive
                          ? darkMode ? 'bg-brand-500/15 text-brand-300 font-bold' : 'bg-brand-500/10 text-brand-700 font-bold'
                          : darkMode
                            ? 'text-ink-400 hover:bg-white/5 hover:text-ink-100'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    } active:scale-[0.98]`}
                  >
                    <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Lecturer analytics tools */}
          {isLecturer && (
            <div className="mt-3">
              <div className={`text-[10px] font-bold uppercase tracking-[0.08em] px-1 mb-1.5 ${darkMode ? 'text-ink-400' : 'text-slate-500'}`}>
                {t('analyticsTools')}
              </div>
              {[
                { id: 'analytics', label: t('analysis'), icon: NavIconAnalytics },
                { id: 'aiReport', label: t('aiReport'), icon: NavIconReport },
                { id: 'grading', label: t('grading'), icon: NavIconGrading },
                { id: 'reports', label: t('reports'), icon: NavIconReport, alwaysOpen: true },
              ].map(item => {
                // The class-grouped Reports overview doesn't need a selected submission.
                const locked = !lecturerToolsUnlocked && !item.alwaysOpen;
                const isActive = activeTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-tour={`nav-${item.id}`}
                    onClick={() => !locked && setActiveTab(item.id)}
                    title={locked ? 'Open Submitted Work and select a submission' : item.label}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs text-left flex items-center gap-2 transition ${
                      locked
                        ? darkMode ? 'text-ink-700 cursor-not-allowed' : 'text-slate-300 cursor-not-allowed'
                        : isActive
                          ? 'bg-brand-gradient text-white font-bold shadow-soft'
                          : darkMode
                            ? 'text-ink-400 hover:bg-white/5 hover:text-ink-100 font-semibold'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-semibold'
                    } active:scale-[0.98]`}
                  >
                    <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{item.label}</span>
                    {locked && <span className="ml-auto text-[10px] font-bold opacity-70">Locked</span>}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`mt-auto pt-3 border-t ${darkMode ? 'border-ink-700' : 'border-slate-200'}`}>
            <button
              type="button"
              onClick={() => setOfflineMode(!offlineMode)}
              className={`w-full px-2.5 py-2 rounded-lg text-xs text-left flex items-center gap-2 border transition active:scale-[0.98] ${
                offlineMode
                  ? 'bg-amber-400/15 text-amber-400 border-amber-400/40'
                  : darkMode
                    ? 'bg-transparent text-ink-400 border-ink-700 hover:bg-white/5'
                    : 'bg-transparent text-slate-500 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${offlineMode ? 'bg-amber-400' : 'bg-emerald-500 animate-pulse'}`} />
              {offlineMode ? t('offline') : t('online')}
            </button>
          </div>
        </aside>

        {/* CONTENT AREA */}
        <div className={`pl-content ${(activeTab === 'drive' || activeTab === 'editor') ? 'pl-content-flush' : ''}`} style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflowY: (activeTab === 'drive' || activeTab === 'editor') ? 'hidden' : 'auto',
          padding: (activeTab === 'drive' || activeTab === 'editor') ? 0 : '30px',
        }}>
          {backTo && activeTab !== 'drive' && (
            <div style={{ padding: (activeTab === 'drive' || activeTab === 'editor') ? '10px 22px 0' : '0 0 14px' }}>
              <button
                type="button"
                onClick={() => navigate(-1)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition active:scale-[0.98] ${
                  darkMode ? 'border-ink-700 text-ink-200 hover:bg-white/5' : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50'
                }`}
              >
                <span aria-hidden="true">←</span> {backTo}
              </button>
            </div>
          )}
          {/* PEER-65: the live workspace shows its version history and comments as they are, with names. */}
          {anonymousGroup && (activeTab === 'drive' || activeTab === 'editor') && (
            <p role="status" style={{ margin: '8px 22px 0', fontSize: 12, color: darkMode ? '#d0d0d0' : '#444' }}>
              This group is marked anonymously, but the workspace itself (version history, comments) shows names.
              To mark without names, use Submitted Work, AI Report, Analysis and Grading.
            </p>
          )}
          {/* CONTRIBUTION TRACKER */}
          {(activeTab === 'contribution' || activeTab === 'analytics') && isLecturer && (
            <div>
              <h1 style={{ margin: '0 0 30px 0', fontSize: '28px', fontWeight: '700' }}>Contribution & Fairness</h1>
              {isLecturer && !lecturerToolsUnlocked ? (
                <div style={{ textAlign: 'center', padding: '80px 24px', color: darkMode ? '#9a9a9a' : '#888' }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#888', marginBottom: 16, letterSpacing: '0.05em' }}>LOCKED</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8, color: darkMode ? '#ededed' : '#333' }}>No submissions yet</div>
                  <div style={{ fontSize: 14 }}>Select a submission from the Inbox tab to unlock contribution data.</div>
                </div>
              ) : (
              <>
              <AnalyticsPanel
                reports={displayReports.length ? displayReports : workspaceReports}
                groupMembers={studentMembers}
                lecturerIds={groupMeta?.lecturerIds || []}
                memberIds={groupMeta?.memberIds || []}
                activityLog={anonymousGroup ? maskActivity(activityLog, namerOf(groupMeta?.id)) : activityLog}
                darkMode={darkMode}
                currentSubmissionReport={displayReports[0] || workspaceReports[0] || null}
                workspaceCreatedAt={groupMeta?.createdDate || (groupMeta?.createdAt?.seconds ? groupMeta.createdAt.seconds * 1000 : null)}
                deadline={effectiveDeadline(groupMeta)}
              />
              {false && (<>
              <div style={{
                background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                borderRadius: '12px',
                padding: '24px',
                backdropFilter: 'blur(10px)',
                marginBottom: '24px',
              }}>
                <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', fontWeight: '600' }}>Member Contributions</h2>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={studentMembers}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#2e2e2e' : '#e0e0e0'} />
                    <XAxis dataKey="name" stroke={darkMode ? '#9a9a9a' : '#666'} angle={-45} textAnchor="end" height={80} />
                    <YAxis stroke={darkMode ? '#9a9a9a' : '#666'} />
                    <Tooltip contentStyle={{
                      background: darkMode ? '#1c1c1c' : 'white',
                      border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                      borderRadius: '8px',
                      color: darkMode ? '#ededed' : '#0d0d0d',
                    }} />
                    <Legend wrapperStyle={{ color: darkMode ? '#9a9a9a' : '#666' }} />
                    <Bar dataKey="edits" fill="#1D9E75" />
                    <Bar dataKey="timeSpent" fill="#4facfe" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '16px' }}>
                {studentMembers.map(member => (
                  <div key={member.id} style={{
                    background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                    border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                    borderRadius: '12px',
                    padding: '16px',
                    backdropFilter: 'blur(10px)',
                  }}>
                    <div style={{ fontWeight: '600', marginBottom: '8px', fontSize: '14px' }}>{member.name}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 10 }}>
                      {(member.badges || []).map((b) => (
                        <span key={b.label} style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: `${b.color}22`, color: b.color, fontWeight: 600 }}>
                          {b.label}
                        </span>
                      ))}
                    </div>
                    <div style={{ fontSize: 11, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 8 }}>Activity heatmap (7 days)</div>
                    <div style={{ display: 'flex', gap: 3, marginBottom: 12, alignItems: 'flex-end', height: 36 }}>
                      {(member.heatmap || [0, 0, 0, 0, 0, 0, 0]).map((v, i) => (
                        <div
                          key={i}
                          title={`Day ${i}: ${v}`}
                          style={{
                            flex: 1,
                            height: `${Math.max(8, (v / Math.max(1, ...(member.heatmap || [1]))) * 32)}px`,
                            background: `rgba(29, 158, 117, ${0.25 + (v / Math.max(1, ...(member.heatmap || [1]))) * 0.75})`,
                            borderRadius: 2,
                          }}
                        />
                      ))}
                    </div>
                    <div style={{ display: 'grid', gap: '8px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: darkMode ? '#9a9a9a' : '#666' }}>Edits</span>
                        <span style={{ fontWeight: '600', color: darkMode ? '#2fb886' : '#13795F' }}>{member.edits}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: darkMode ? '#9a9a9a' : '#666' }}>Time Spent</span>
                        <span style={{ fontWeight: '600', color: '#4facfe' }}>{formatDuration(member.timeSpent)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: darkMode ? '#9a9a9a' : '#666' }}>Task Completion</span>
                        <span style={{ fontWeight: '600', color: '#ffc107' }}>{member.tasksAssigned ? `${member.tasksDone} of ${member.tasksAssigned}` : 'No tasks'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{
                background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                borderRadius: '12px',
                padding: '24px',
                backdropFilter: 'blur(10px)',
                marginTop: '24px',
                marginBottom: '24px',
              }}>
                <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', fontWeight: '600' }}>Contribution Distribution</h2>
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={studentMembers}
                      dataKey="edits"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {studentMembers.map((entry, index) => (
                        <Cell key={`cell-${index}`} aria-label={`${entry.name}: ${entry.edits} edits`} fill={['#1D9E75', '#4facfe', '#ffc107', '#e74c3c'][index % 4]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{
                      background: darkMode ? '#1c1c1c' : 'white',
                      border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                      borderRadius: '8px',
                      color: darkMode ? '#ededed' : '#0d0d0d',
                    }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div style={{
                background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                borderRadius: '12px',
                padding: '24px',
                backdropFilter: 'blur(10px)',
                marginBottom: '24px',
              }}>
                <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', fontWeight: '600' }}>Activity Timeline</h2>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={(studentMembers[0]?.contributions || [0,0,0,0,0,0]).map((val, idx) => ({
                    day: `Day ${idx + 1}`,
                    ...Object.fromEntries(studentMembers.map(m => [m.name, m.contributions[idx]]))
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#2e2e2e' : '#e0e0e0'} />
                    <XAxis dataKey="day" stroke={darkMode ? '#9a9a9a' : '#666'} />
                    <YAxis stroke={darkMode ? '#9a9a9a' : '#666'} />
                    <Tooltip contentStyle={{
                      background: darkMode ? '#1c1c1c' : 'white',
                      border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                      borderRadius: '8px',
                      color: darkMode ? '#ededed' : '#0d0d0d',
                    }} />
                    <Legend wrapperStyle={{ color: darkMode ? '#9a9a9a' : '#666' }} />
                    {studentMembers.map((member, idx) => (
                      <Line key={member.id} type="monotone" dataKey={member.name} stroke={['#1D9E75', '#4facfe', '#ffc107', '#e74c3c'][idx % 4]} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div style={{
                background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                borderRadius: '12px',
                padding: '24px',
                backdropFilter: 'blur(10px)',
                marginBottom: '24px',
              }}>
                <h2 style={{ margin: '0 0 20px 0', fontSize: '18px', fontWeight: '600' }}>Fairness Scores</h2>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={studentMembers}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#2e2e2e' : '#e0e0e0'} />
                    <XAxis dataKey="name" stroke={darkMode ? '#9a9a9a' : '#666'} angle={-45} textAnchor="end" height={80} />
                    <YAxis stroke={darkMode ? '#9a9a9a' : '#666'} domain={[0, 100]} />
                    <Tooltip contentStyle={{
                      background: darkMode ? '#1c1c1c' : 'white',
                      border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                      borderRadius: '8px',
                      color: darkMode ? '#ededed' : '#0d0d0d',
                    }} />
                    <Bar dataKey="fairnessScore" fill="#1D9E75" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                {studentMembers.map(member => (
                  <div key={member.id} style={{
                    background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                    border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                    borderRadius: '12px',
                    padding: '20px',
                    backdropFilter: 'blur(10px)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                      <div style={{ fontWeight: '600' }}>{member.name}</div>
                      <div style={{
                        background: member.fairnessScore > 75 ? 'rgba(29, 158, 117, 0.2)' : member.fairnessScore > 50 ? 'rgba(255, 193, 7, 0.2)' : 'rgba(231, 76, 60, 0.2)',
                        color: member.fairnessScore > 75 ? '#1D9E75' : member.fairnessScore > 50 ? '#ffc107' : '#e74c3c',
                        padding: '4px 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: '600',
                      }}>
                        {member.fairnessScore}%
                      </div>
                    </div>

                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ fontSize: '12px', color: darkMode ? '#9a9a9a' : '#666', marginBottom: '4px' }}>Score Distribution</div>
                      <div style={{
                        width: '100%',
                        height: '8px',
                        background: darkMode ? '#121212' : '#f0f0f0',
                        borderRadius: '4px',
                        overflow: 'hidden',
                      }}>
                        <div style={{
                          height: '100%',
                          width: `${member.fairnessScore}%`,
                          background: 'linear-gradient(90deg, #1D9E75 0%, #0F6E56 100%)',
                          transition: 'width 0.3s ease',
                        }} />
                      </div>
                    </div>

                    <div style={{
                      fontSize: '12px',
                      padding: '12px',
                      background: member.status === 'top-contributor' ? 'rgba(29, 158, 117, 0.1)' : member.status === 'low-contributor' ? 'rgba(231, 76, 60, 0.1)' : 'rgba(79, 172, 254, 0.1)',
                      borderRadius: '6px',
                      color: member.status === 'top-contributor' ? '#1D9E75' : member.status === 'low-contributor' ? '#e74c3c' : '#4facfe',
                      fontWeight: '500',
                    }}>
                      {member.status === 'top-contributor' && 'Excellent contributor - above average'}
                      {member.status === 'low-contributor' && 'Low contributor - needs engagement'}
                      {member.status === 'balanced' && 'Balanced contributor - good participation'}
                    </div>
                  </div>
                ))}
              </div>
              </>)}
              </>
              )}
            </div>
          )}

          {/* LECTURER — AI REPORT for the selected submission */}
          {activeTab === 'aiReport' && isLecturer && (
            <div>
              <h1 style={{ margin: '0 0 8px 0', fontSize: '28px', fontWeight: '700' }}>AI Report</h1>
              {!lecturerToolsUnlocked || !effectiveLecturerSubmission ? (
                <div style={{ textAlign: 'center', padding: '80px 24px', color: darkMode ? '#9a9a9a' : '#888' }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#888', marginBottom: 16, letterSpacing: '0.05em' }}>NO SUBMISSION SELECTED</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8, color: darkMode ? '#ededed' : '#333' }}>Open a submission to review</div>
                  <div style={{ fontSize: 14 }}>Go to <strong>Submitted Work</strong> and select a student submission, then use AI Report, Analysis, and Grading.</div>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
                    <p style={{ margin: 0, fontSize: 13, color: darkMode ? '#9a9a9a' : '#666' }}>
                      <strong style={{ color: darkMode ? '#ededed' : '#333' }}>{effectiveLecturerSubmission.fileName || effectiveLecturerSubmission.folderName || 'Submission'}</strong>
                      {' · '}Submitted by {effectiveLecturerSubmission.submittedByName || 'Student'}
                      {effectiveLecturerSubmission.submittedAt ? ` · ${formatDateTime(effectiveLecturerSubmission.submittedAt)}` : ''}
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setFileViewer({
                          name: effectiveLecturerSubmission.fileName || effectiveLecturerSubmission.folderName || 'Submission',
                          // Sanitised up front so HTML that is empty once cleaned falls back
                          // to the text or the "no content" message instead of a blank page.
                          html: sanitizeHtml(lecturerDocContent.html),
                          text: lecturerDocContent.text,
                          references: lecturerDocContent.references,
                        });
                      }}
                      style={{
                        padding: '8px 16px', borderRadius: 8, border: '1px solid #1D9E75',
                        background: 'transparent', color: darkMode ? '#2fb886' : '#13795F', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                      }}
                    >
                      View submitted file
                    </button>
                    {lecturerDocContent.authorship && (
                      <button
                        type="button"
                        onClick={() => setAuthorView(true)}
                        title="The whole document, coloured by the student who wrote each part"
                        style={{
                          padding: '8px 16px', borderRadius: 8, border: '1px solid #1D9E75',
                          background: '#1D9E75', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                        }}
                      >
                        Who wrote what
                      </button>
                    )}
                    {(displayReports[0] || workspaceReports[0]) && groupMeta?.recheck?.status !== 'done' && (
                      <button
                        type="button"
                        disabled={rechecking}
                        title="You can have a submission checked again once. The first report is kept."
                        onClick={() => recheck(displayReports[0] || workspaceReports[0])}
                        style={{
                          padding: '8px 16px', borderRadius: 8, border: '1px solid #1D9E75',
                          background: 'transparent', color: darkMode ? '#2fb886' : '#13795F', fontSize: 13, fontWeight: 600, cursor: rechecking ? 'wait' : 'pointer',
                        }}
                      >
                        {rechecking ? 'Checking…' : 'Check again (once)'}
                      </button>
                    )}
                    </div>
                  </div>
                  {(displayReports[0] || workspaceReports[0])
                    ? <ReportCard
                        report={displayReports[0] || workspaceReports[0]}
                        documentHtml={lecturerDocContent.html}
                        documentText={lecturerDocContent.text}
                        pasteEvents={lecturerPasteEvents}
                        suggestedGradeOverride={gradeForReport(displayReports[0] || workspaceReports[0])}
                        darkMode={darkMode}
                      />
                    : (() => {
                        const why = missingReportMessage(effectiveLecturerSubmission);
                        return (
                          <div role="status" style={{ maxWidth: 560, margin: '32px auto', padding: 24, borderRadius: 12, textAlign: 'left',
                            border: `1px solid ${darkMode ? '#2e2e2e' : '#e2e8e4'}`, background: darkMode ? 'rgba(28,28,28,0.7)' : '#fff' }}>
                            <h2 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700 }}>{why.title}</h2>
                            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: darkMode ? '#b5b5b5' : '#555' }}>{why.body}</p>
                            {!why.waiting && effectiveLecturerSubmission && (
                              <button type="button" onClick={() => setActiveTab('grading')}
                                style={{ marginTop: 14, padding: '8px 16px', borderRadius: 8, border: '1px solid #1D9E75', background: 'transparent', color: darkMode ? '#2fb886' : '#13795F', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                                Open Grading
                              </button>
                            )}
                          </div>
                        );
                      })()}
                </>
              )}
            </div>
          )}

          {/* STUDENT — MY REPORT (own submission only) */}
          {activeTab === 'aiReport' && !isLecturer && (
            <div>
              <h1 style={{ margin: '0 0 24px 0', fontSize: '28px', fontWeight: '700' }}>My Report</h1>
              {(() => {
                const myReport =
                  (selectedSubmission && submissionReports.find((r) => r.id === selectedSubmission.reportId)) ||
                  submissionReports.find((r) => r.userId === currentUser?.uid) ||
                  submissionReports[0] ||
                  null;
                if (!myReport) return null; // handled below
                // The student's FINAL grade (what the lecturer assigned) + any override reason,
                // so they see their actual mark and the justification — not just the AI suggestion.
                const myGradeRecord = gradeOverrides.__records?.[currentUser?.uid];
                const myFinal = gradeOverrides[currentUser?.uid];
                const myNotes = partNoteList(myGradeRecord?.partNotes);
                const reportGroup = myReport.groupId || myReport.workspaceId || activeGroupId;
                const hidden = reportGroup === groupMeta?.id && !gradesReleasedFor(groupMeta);
                return (
                  <>
                    {hidden && (
                      <div role="status" style={{ border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 12, padding: '14px 18px', marginBottom: 20, fontSize: 13, color: darkMode ? '#d0d0d0' : '#444' }}>
                        <strong>Your lecturer hasn’t released grades yet.</strong> You’ll get a notification when they do.
                      </div>
                    )}
                    {!hidden && myFinal !== undefined && (
                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
                        background: darkMode ? 'rgba(29,158,117,0.12)' : 'rgba(29,158,117,0.08)',
                        border: `1px solid ${darkMode ? 'rgba(29,158,117,0.4)' : 'rgba(29,158,117,0.3)'}`,
                        borderRadius: 12, padding: '16px 20px', marginBottom: 20,
                      }}>
                        <div>
                          <div style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 4 }}>Your Grade (final, set by lecturer)</div>
                          {myGradeRecord?.overrideReason && (
                            <div style={{ fontSize: 12, fontStyle: 'italic', color: darkMode ? '#bdbdbd' : '#555' }}>
                              Lecturer’s note: “{myGradeRecord.overrideReason}”
                            </div>
                          )}
                          {myNotes.length > 0 && (
                            <dl style={{ margin: '8px 0 0', fontSize: 12, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px', color: darkMode ? '#d0d0d0' : '#444' }}>
                              {myNotes.map((n) => (
                                <Fragment key={n.key}><dt style={{ fontWeight: 600 }}>{n.label}</dt><dd style={{ margin: 0 }}>{n.text}</dd></Fragment>
                              ))}
                            </dl>
                          )}
                        </div>
                        <div style={{ fontSize: 32, fontWeight: 800, color: myFinal > 8 ? '#1D9E75' : myFinal > 6 ? '#e0a800' : '#e74c3c' }}>
                          {myFinal}/10
                        </div>
                      </div>
                    )}
                    {/* PEER-57: the lecturer's comments on the handed-in text, read with the grade */}
                    <LecturerComments groupId={myReport.groupId || myReport.workspaceId || activeGroupId} darkMode={darkMode} onOpen={(fileId) => openNotice({ view: 'workspace', groupId: myReport.groupId || myReport.workspaceId || activeGroupId, fileId })} />
                    <ReportCard report={myReport} documentHtml={myReport.documentContent?.html || ''} suggestedGradeOverride={gradeForReport(myReport)} gradeHidden={hidden} darkMode={darkMode} />
                  </>
                );
              })()}
              {(() => {
                const myReport =
                  (selectedSubmission && submissionReports.find((r) => r.id === selectedSubmission.reportId)) ||
                  submissionReports.find((r) => r.userId === currentUser?.uid) ||
                  submissionReports[0] ||
                  null;
                return myReport ? null : (
                  <div style={{ textAlign: 'center', padding: '80px 24px', color: darkMode ? '#9a9a9a' : '#888' }}>
                    <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8, color: darkMode ? '#ededed' : '#333' }}>No report yet</div>
                    <div style={{ fontSize: 14 }}>Submit a file from your workspace to generate your AI report.</div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* GRADING PANEL — lecturer only */}
          {activeTab === 'grading' && isLecturer && (
            <div>
              <h1 style={{ margin: '0 0 30px 0', fontSize: '28px', fontWeight: '700' }}>Automated Grading Suggestions</h1>
              {isLecturer && !lecturerToolsUnlocked ? (
                <div style={{ textAlign: 'center', padding: '80px 24px', color: darkMode ? '#9a9a9a' : '#888' }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#888', marginBottom: 16, letterSpacing: '0.05em' }}>LOCKED</div>
                  <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8, color: darkMode ? '#ededed' : '#333' }}>No submissions yet</div>
                  <div style={{ fontSize: 14 }}>Grade suggestions will appear here once students submit their work.</div>
                </div>
              ) : (
              <>
              <div style={{
                background: 'rgba(255, 193, 7, 0.1)',
                border: '1px solid rgba(255, 193, 7, 0.3)',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '24px',
              }}>
                {/* PEER-55: dark amber on light (the yellow text was hard to read). */}
                <div style={{ fontSize: '13px', lineHeight: 1.5, color: darkMode ? '#ffd666' : '#6b4e00' }}>
                  <strong>How grades are suggested:</strong> the writing quality (grammar, clarity, structure,
                  content), with small deductions for how the work was done. AI detection is a signal, not
                  proof. Handed-in work is frozen, and the grade you set is final.
                </div>
              </div>

              {/* PEER-59: grades reach the students together, when the lecturer releases them. */}
              <Suspense fallback={null}>
                <GradeOversight key={activeGroupId} darkMode={darkMode} studentCount={studentMembers.length}
                  gradedCount={studentMembers.filter((m) => gradeOverrides[m.id] !== undefined).length}
                  onReport={() => setActiveTab('aiReport')} onDocument={() => setAuthorView(true)}
                  canViewDocument={Boolean(lecturerDocContent.authorship)} />
              </Suspense>
              <ReleaseGradesBar
                groupId={activeGroupId}
                released={gradesReleasedFor(groupMeta)}
                gradedCount={studentMembers.filter((m) => gradeOverrides[m.id] !== undefined).length}
                studentCount={studentMembers.length}
                darkMode={darkMode}
                pushToast={pushToast}
              />
              {anonymousGroup ? (
                <p role="status" style={{ margin: '0 0 20px', fontSize: 13, color: darkMode ? '#ededed' : '#222' }}>
                  <strong>Anonymous marking.</strong> Students show as Student A, Student B and so on, here and on every
                  marking screen. Their names come back when you release the grades. You can turn this off on the
                  assignment in Modules.
                </p>
              ) : (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, marginBottom: 20, color: darkMode ? '#ededed' : '#222' }}>
                <input type="checkbox" checked={hideNames} onChange={(e) => setHideNames(e.target.checked)} style={{ marginTop: 2 }} />
                <span>
                  Hide names while grading
                  <span style={{ display: 'block', fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>
                    Names show again once you save a student’s grade. The document and the report still say who wrote what.
                  </span>
                </span>
              </label>
              )}

              {!canSuggestGrade && (
                <p role="status" style={{ margin: '0 0 20px', fontSize: 14, color: darkMode ? '#ededed' : '#333' }}>
                  The AI check was not available for this submission, so no grade is suggested. Read the work and set each grade yourself.
                </p>
              )}

              {/* Lecturer-configurable expected active-writing time. Drives the low-effort
                  time threshold; persisted to the workspace and applied to all grades live. */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
                background: darkMode ? 'rgba(28,28,28,0.6)' : 'rgba(255,255,255,0.8)',
                border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                borderRadius: 12, padding: '14px 18px', marginBottom: 20,
              }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: darkMode ? '#ededed' : '#222' }}>
                  Expected active-writing time
                </span>
                <input
                  type="number" min="1" max="600" value={timeCapInput} aria-label="Expected active-writing time in minutes"
                  onChange={(e) => setTimeCapInput(e.target.value)}
                  style={{ width: 90, padding: '8px 10px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fff', color: darkMode ? '#ededed' : '#111', fontSize: 13 }}
                />
                <span style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>minutes (students reaching this get full time marks)</span>
                <button
                  type="button"
                  disabled={savingTimeCap}
                  onClick={async () => {
                    const v = Math.max(1, Math.min(600, parseInt(timeCapInput, 10) || 60));
                    setSavingTimeCap(true);
                    try {
                      await updateWorkspace(activeGroupId, { timeCapMinutes: v });
                      pushToast?.(`Expected time set to ${v} min`);
                    } catch { pushToast?.('Could not save time setting'); }
                    finally { setSavingTimeCap(false); }
                  }}
                  style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: savingTimeCap ? '#9aa0a6' : 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: savingTimeCap ? 'not-allowed' : 'pointer' }}
                >
                  {savingTimeCap ? 'Saving…' : 'Save'}
                </button>
              </div>

              <div style={{ display: 'grid', gap: '16px' }}>
                {studentMembers.map((member, memberIndex) => {
                  const grade = behaviorGradeFor(member);
                  const suggestedGradeVal = getSuggestedGrade(member);
                  const displayGrade = getDisplayGrade(member);
                  const hasOverride = gradeOverrides[member.id] !== undefined;
                  const isEditing = editingGradeId === member.id;
                  const isExpanded = expandedGradeId === member.id;

                  return (
                    <div key={member.id} style={{
                      background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255, 255, 255, 0.8)',
                      border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                      borderRadius: '12px',
                      padding: '20px',
                      backdropFilter: 'blur(10px)',
                      transition: 'border-color 0.2s',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                        <div>
                          <div style={{ fontWeight: '600', marginBottom: '12px', fontSize: '15px' }}>{gradingName(member, memberIndex, { hideNames, graded: hasOverride })}</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '16px', fontSize: '13px' }}>
                            <div>
                              <span style={{ color: darkMode ? '#9a9a9a' : '#666', display: 'block', marginBottom: '4px' }}>Writing base</span>
                              <span style={{ fontWeight: '600', color: canSuggestGrade ? '#1D9E75' : (darkMode ? '#d0d6d3' : '#3d4a44'), fontSize: '14px' }}>{canSuggestGrade ? `${grade.writingScore}/10` : 'Not checked'}</span>
                            </div>
                            {/* PEER-43: their own tasks done by the deadline, and how much they count. */}
                            <div title="Tasks given to this student and done by the deadline. Only they could tick them.">
                              <span style={{ color: darkMode ? '#9a9a9a' : '#666', display: 'block', marginBottom: '4px' }}>Tasks</span>
                              <span style={{ fontWeight: '600', fontSize: '14px' }}>
                                {grade.behaviorSummary.tasksAssigned
                                  ? `${grade.behaviorSummary.tasksDone} of ${grade.behaviorSummary.tasksAssigned}${grade.tasksWeight ? ` · ${Math.round(grade.tasksWeight * 100)}%` : ''}`
                                  : 'None given'}
                              </span>
                            </div>
                            <div>
                              <span style={{ color: darkMode ? '#9a9a9a' : '#666', display: 'block', marginBottom: '4px' }}>Penalties</span>
                              {(() => {
                                // PEER-55: no deductions is not a warning, so it isn't red.
                                const total = grade.penalties.time + grade.penalties.edits + grade.penalties.paste + grade.penalties.ai;
                                return <span style={{ fontWeight: '600', color: total > 0 ? '#c0392b' : (darkMode ? '#d0d6d3' : '#3d4a44'), fontSize: '14px' }}>{total > 0 ? `−${total}` : 'None'}</span>;
                              })()}
                            </div>
                            <div>
                              <span style={{ color: darkMode ? '#9a9a9a' : '#666', display: 'block', marginBottom: '4px' }}>Flags</span>
                              <span style={{ fontWeight: '600', color: grade.flags.length ? '#ffc107' : '#1D9E75', fontSize: '14px' }}>
                                {grade.flags.length ? grade.flags.length : 'None'}
                              </span>
                            </div>
                          </div>
                          {grade.flags.length > 0 && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                              {grade.flags.map((fl) => (
                                <span key={fl} style={{ fontSize: 10, fontWeight: 700, color: '#fff', background: fl === 'High Paste Usage' ? '#daa520' : fl === 'Possible AI Assistance' ? '#dc143c' : '#e67e22', borderRadius: 4, padding: '2px 6px' }}>
                                  {fl}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '12px' }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '12px', color: darkMode ? '#9a9a9a' : '#666', marginBottom: '4px' }}>
                              {!canSuggestGrade ? 'Final grade' : hasOverride ? 'Final Grade (overridden)' : 'AI Suggested Grade'}
                            </div>
                            {!hasOverride && canSuggestGrade && (
                              <div style={{ fontSize: 10, color: darkMode ? '#9a9a9a' : '#999', marginBottom: 6 }}>
                                AI suggests {suggestedGradeVal}/10
                              </div>
                            )}
                            {isEditing ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <input
                                    type="number"
                                    min={0}
                                    max={10}
                                    value={overrideInput}
                                    onChange={(e) => setOverrideInput(e.target.value)}
                                    style={{
                                      width: 56,
                                      padding: '8px',
                                      borderRadius: 6,
                                      border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                                      background: darkMode ? '#121212' : '#fff',
                                      color: darkMode ? '#ededed' : '#0d0d0d',
                                      fontSize: 16,
                                      fontWeight: 700,
                                    }}
                                  />
                                  <span style={{ fontSize: 14 }}>/10</span>
                                </div>
                                {/* Reason required only when the entered grade differs from the AI suggestion. */}
                                {canSuggestGrade && Number(overrideInput) !== Number(suggestedGradeVal) && (
                                  <textarea
                                    value={overrideReasonInput}
                                    onChange={(e) => setOverrideReasonInput(e.target.value)}
                                    placeholder={`Reason for changing from AI's ${suggestedGradeVal}/10 (required)`}
                                    rows={2}
                                    style={{
                                      width: 240,
                                      padding: '8px',
                                      borderRadius: 6,
                                      border: `1px solid ${overrideReasonInput.trim() ? (darkMode ? '#2e2e2e' : '#ddd') : '#e74c3c'}`,
                                      background: darkMode ? '#121212' : '#fff',
                                      color: darkMode ? '#ededed' : '#0d0d0d',
                                      fontSize: 12,
                                      resize: 'vertical',
                                    }}
                                  />
                                )}
                                {/* PEER-59: optional notes per rubric part, shown to the student with the grade. */}
                                <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gap: 6, width: 240 }}>
                                  <legend style={{ fontSize: 11, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 4, textAlign: 'right', width: '100%' }}>Notes for the student (optional)</legend>
                                  {RUBRIC_PARTS.map(({ key, label }) => (
                                    <label key={key} style={{ display: 'grid', gap: 2, fontSize: 11, color: darkMode ? '#d0d0d0' : '#444' }}>
                                      {label}
                                      <textarea rows={1} maxLength={PART_NOTE_MAX} value={partNotesInput[key] || ''}
                                        onChange={(e) => setPartNotesInput((n) => ({ ...n, [key]: e.target.value }))}
                                        style={{ padding: 6, borderRadius: 6, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fff', color: darkMode ? '#ededed' : '#0d0d0d', fontSize: 12, resize: 'vertical' }} />
                                    </label>
                                  ))}
                                </fieldset>
                              </div>
                            ) : (
                              <div style={{
                                fontSize: displayGrade == null ? '18px' : '28px',
                                fontWeight: '700',
                                // PEER-55: "No grade yet" is not a bad grade, so it isn't red.
                                color: displayGrade == null ? (darkMode ? '#b8c2bd' : '#4b5a53') : displayGrade > 8 ? '#1D9E75' : displayGrade > 6 ? (darkMode ? '#ffc107' : '#9a6b00') : '#e74c3c',
                                background: hasOverride
                                  ? darkMode ? 'rgba(79, 172, 254, 0.2)' : 'rgba(79, 172, 254, 0.12)'
                                  : darkMode ? 'rgba(29, 158, 117, 0.2)' : 'rgba(29, 158, 117, 0.1)',
                                padding: '8px 16px',
                                borderRadius: '8px',
                                border: hasOverride ? '1px solid #4facfe' : 'none',
                              }}>
                                {displayGrade == null ? 'No grade yet' : `${displayGrade}/10`}
                              </div>
                            )}
                          </div>
                          {/* Show the lecturer's justification for any override (accountability trail). */}
                          {!isEditing && hasOverride && gradeOverrides.__records?.[member.id]?.overrideReason && (
                            <div style={{
                              maxWidth: 260,
                              textAlign: 'right',
                              fontSize: 11,
                              fontStyle: 'italic',
                              color: darkMode ? '#9a9a9a' : '#666',
                              borderRight: '2px solid #4facfe',
                              paddingRight: 8,
                            }}>
                              “{gradeOverrides.__records[member.id].overrideReason}”
                              <div style={{ fontStyle: 'normal', fontSize: 10, marginTop: 2 }}>
                                — AI suggested {gradeOverrides.__records[member.id].suggestedGrade}/10
                              </div>
                            </div>
                          )}
                          {!isEditing && partNoteList(gradeOverrides.__records?.[member.id]?.partNotes).length > 0 && (
                            <dl style={{ margin: 0, maxWidth: 260, fontSize: 11, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 8px', color: darkMode ? '#bdbdbd' : '#555' }}>
                              {partNoteList(gradeOverrides.__records[member.id].partNotes).map((n) => (
                                <Fragment key={n.key}><dt style={{ fontWeight: 600 }}>{n.label}</dt><dd style={{ margin: 0 }}>{n.text}</dd></Fragment>
                              ))}
                            </dl>
                          )}
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              onClick={() => setExpandedGradeId(isExpanded ? null : member.id)}
                              style={{ background: 'transparent', color: darkMode ? '#4facfe' : '#1a6fb5', border: `1px solid ${darkMode ? '#4facfe' : '#1a6fb5'}`, padding: '8px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                            >
                              {isExpanded ? 'Hide details' : displayGrade == null ? 'See the details' : 'Why this grade?'}
                            </button>
                            {isEditing ? (
                              <>
                                <button type="button" onClick={() => saveGradeOverrideHandler(member.id)} style={{ background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '6px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>Save</button>
                                <button type="button" onClick={() => { setEditingGradeId(null); setOverrideInput(''); setOverrideReasonInput(''); setPartNotesInput({}); }} style={{ background: 'transparent', color: darkMode ? '#9a9a9a' : '#666', border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, padding: '8px 14px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Cancel</button>
                              </>
                            ) : (
                              <>
                                <button type="button" onClick={() => startGradeOverride(member)} style={{ background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>{!canSuggestGrade ? (hasOverride ? 'Edit grade' : 'Set grade') : hasOverride ? 'Edit Override' : 'Override Grade'}</button>
                                {hasOverride && (
                                  <button type="button" onClick={() => clearGradeOverrideHandler(member.id)} style={{ background: 'transparent', color: '#e74c3c', border: '1px solid #e74c3c', padding: '8px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>Reset</button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Behavioural grade breakdown */}
                      {isExpanded && (
                        <div style={{
                          marginTop: 16,
                          paddingTop: 16,
                          borderTop: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
                        }}>
                          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12, color: darkMode ? '#ededed' : '#222' }}>
                            {canSuggestGrade ? `Writing quality (${grade.writingScore}/10)` : 'The writing was not checked, so these are neutral values'}
                          </div>
                          <div style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
                            {[
                              { label: 'Grammar', value: grade.scores.grammar },
                              { label: 'Clarity', value: grade.scores.clarity },
                              { label: 'Structure', value: grade.scores.structure },
                              { label: 'Content', value: grade.scores.content },
                            ].map(f => (
                              <div key={f.label} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 56px', gap: 8, alignItems: 'center', fontSize: 12 }}>
                                <span style={{ color: darkMode ? '#d4d4d4' : '#444' }}>{f.label}</span>
                                <div style={{ background: darkMode ? '#222' : '#eef', borderRadius: 4, height: 8, overflow: 'hidden' }}>
                                  <div style={{ width: `${Math.min(100, f.value * 10)}%`, height: '100%', background: f.value >= 7 ? '#1D9E75' : f.value >= 4 ? '#ffc107' : '#e74c3c', borderRadius: 4, transition: 'width 0.4s' }} />
                                </div>
                                <span style={{ color: darkMode ? '#2fb886' : '#13795F', fontWeight: 600 }}>{f.value}/10</span>
                              </div>
                            ))}
                          </div>

                          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: darkMode ? '#ededed' : '#222' }}>
                            Behaviour signals
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, marginBottom: 14, fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>
                            <span>Time spent: <strong style={{ color: darkMode ? '#ededed' : '#222' }}>{formatSecondsExact(grade.behaviorSummary.timeSpentSeconds)}</strong> ({grade.behaviorSummary.effort} effort)</span>
                            <span>Edits: <strong style={{ color: darkMode ? '#ededed' : '#222' }}>{grade.behaviorSummary.editCount}</strong></span>
                            <span>Paste usage: <strong style={{ color: darkMode ? '#ededed' : '#222' }}>{grade.behaviorSummary.pastePercentage}%</strong></span>
                            <span>AI likelihood: <strong style={{ color: darkMode ? '#ededed' : '#222' }}>{Math.round(grade.behaviorSummary.aiProbability * 100)}%</strong> ({grade.behaviorSummary.aiLevel}, a signal, not proof)</span>
                            <span>Tasks: <strong style={{ color: darkMode ? '#ededed' : '#222' }}>{grade.behaviorSummary.tasksAssigned ? `${grade.behaviorSummary.tasksDone} of ${grade.behaviorSummary.tasksAssigned} done by the deadline` : 'none given'}</strong></span>
                          </div>

                          {/* PEER-43: the paste events behind the paste figure, as recorded at hand-in. */}
                          <PasteEventList events={lecturerDocContent.pasteEvents} uid={member.uid || member.id} darkMode={darkMode} />

                          {(grade.penalties.time || grade.penalties.edits || grade.penalties.paste || grade.penalties.ai) ? (
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                              {grade.penalties.time > 0 && <PenaltyChip label={`−${grade.penalties.time} low time`} />}
                              {grade.penalties.edits > 0 && <PenaltyChip label={`−${grade.penalties.edits} few edits`} />}
                              {grade.penalties.paste > 0 && <PenaltyChip label={`−${grade.penalties.paste} high paste`} />}
                              {grade.penalties.ai > 0 && <PenaltyChip label={`−${grade.penalties.ai} possible AI`} />}
                            </div>
                          ) : (
                            <div style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 12 }}>No behavioural penalties applied.</div>
                          )}

                          <div style={{
                            padding: '10px 14px', borderRadius: 8,
                            background: darkMode ? 'rgba(29, 158, 117, 0.1)' : 'rgba(29, 158, 117, 0.06)',
                            border: `1px solid ${darkMode ? 'rgba(29,158,117,0.3)' : 'rgba(29,158,117,0.2)'}`,
                            fontSize: 12, marginBottom: 10,
                          }}>
                            <span style={{ color: darkMode ? '#9a9a9a' : '#666' }}>
                              {grade.tasksWeight
                                ? `Base: writing ${grade.writingScore} × ${Math.round((1 - grade.tasksWeight) * 100)}% + tasks ${grade.tasksScore} × ${Math.round(grade.tasksWeight * 100)}% = ${grade.baseScore}. Final: ${grade.baseScore} − `
                                : `Final: base ${grade.baseScore} − `}
                              {grade.penalties.time + grade.penalties.edits + grade.penalties.paste + grade.penalties.ai} =&nbsp;
                            </span>
                            <span style={{ fontWeight: 700, color: darkMode ? '#2fb886' : '#13795F' }}>{grade.recommendedScore}/10</span>
                          </div>

                          <p style={{ margin: 0, fontSize: 12, color: darkMode ? '#9a9a9a' : '#666', lineHeight: 1.6 }}>
                            {grade.lecturerNote}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              </>
              )}
            </div>
          )}

          {/* EDITOR — open file */}
          {activeTab === 'editor' && openFile && (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ padding: '8px 16px', background: darkMode ? 'rgba(18, 18, 18,0.8)' : '#fff', borderBottom: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, display: 'flex', alignItems: 'center', gap: 10 }}>
                <button type="button" onClick={() => setActiveTab('drive')}
                  style={{ background: 'none', border: 'none', color: darkMode ? '#2fb886' : '#13795F', cursor: 'pointer', fontSize: 13, fontWeight: 600, padding: '4px 8px', borderRadius: 6 }}>
                  ← Back to Files
                </button>
                <span style={{ color: darkMode ? '#9a9a9a' : '#999', fontSize: 12 }}>›</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: darkMode ? '#ededed' : '#222' }}>{openFile.name}</span>
              </div>
              <WorkspacePanel
                editorTourActive={editorTour}
                darkMode={darkMode}
                onToggleDarkMode={toggleThemeSaved}
                onStartEditorTour={onboarding.enabled ? () => setEditorTour(true) : undefined}
                onFileRenamed={(id, name) => setOpenFile((f) => (f?.id === id ? { ...f, name } : f))}
                currentUser={currentUser}
                editableWorkspace={groupMeta?.ownerId === currentUser?.uid && !groupMeta?.assignmentId}
                groupId={activeGroupId}
                groupMembers={groupMembers}
                pushToast={pushToast}
                pushActivity={pushActivity}
                deadline={effectiveDeadline(groupMeta)}
                locked={groupMeta?.locked === true}
                createdDate={groupMeta?.createdDate || null}
                submissions={submissionReports}
                workspaceSubmissions={workspaceSubmissions}
                lecturerIds={groupMeta?.lecturerIds || []}
                canSubmit={!isLecturer && Boolean(groupMeta?.collegeId)}
                tasksWeight={groupMeta?.rubric?.tasks ?? DEFAULT_RUBRIC.tasks}
                wordGoal={cleanWordGoal(groupMeta?.wordGoal)}
                individual={groupMeta?.individual === true}
                canInvite={!groupMeta?.assignmentId}
                submission={groupMeta?.submission || null}
                gradesHidden={!isLecturer && groupMeta?.id === activeGroupId && !gradesReleasedFor(groupMeta)}
                initialFile={openFile}
                inlineEditor={true}
                onEditorClose={() => { setOpenFile(null); setActiveTab('drive'); }}
                workspaceLabel={workspaceTitle(groupMeta)}
              />
            </div>
          )}

          {/* DRIVE — always mounted while a workspace is active; hidden via CSS when on another tab
               so subscriptions stay live and files don't disappear after editor close */}
          {activeWorkspaceId && (
            <div style={{ flex: 1, minHeight: 0, flexDirection: 'column',
              display: activeTab === 'drive' ? 'flex' : 'none' }}>
              <WorkspaceDrive
                workspaceId={activeWorkspaceId}
                workspace={groupMeta}
                darkMode={darkMode}
                currentUser={currentUser}
                pushToast={pushToast}
                pushActivity={pushActivity}
                onOpenFile={(file) => { setOpenFile(file); setActiveTab('editor'); }}
                onDelete={() => { setActiveWorkspaceId(null); setGroupMeta(null); setActiveTab('projects'); }}
                backLabel={backTo}
                onBack={() => navigate(-1)}
              />
            </div>
          )}

          {/* WORKSPACES — drive-style list */}
          {activeTab === 'projects' && (showGettingStarted || (demoOn && !onboarding.checklistDone)) && (
            <Suspense fallback={null}>
              <GettingStarted
                role={isLecturer ? 'lecturer' : 'student'}
                api={isCourseApiReady(courseApi) ? courseApi : null}
                groups={availableGroups}
                submissions={submissions}
                marked={onboarding.steps}
                darkMode={darkMode}
                onGo={(tab) => { setActiveTab(tab); if (tab === 'courses') setOpenCourseId(null); }}
                onDone={onboarding.markSteps}
                onDismiss={() => { setShowGettingStarted(false); onboarding.dismissChecklist(); }}
              />
            </Suspense>
          )}
          {activeTab === 'projects' && (
            <WorkspacesScreen
              lecturerHome={isLecturer && isCourseApiReady(courseApi) ? (
                <Suspense fallback={null}>
                  <LecturerHome api={courseApi} language={language} darkMode={darkMode} submissions={submissions} onGo={setActiveTab} />
                </Suspense>
              ) : null}
              isLecturer={isLecturer}
              darkMode={darkMode}
              language={language}
              currentUser={currentUser}
              groups={availableGroups}
              activeWorkspaceId={activeWorkspaceId}
              onOpen={openWorkspace}
              onContextMenu={(e, ws) => { e.preventDefault(); setWsContextMenu({ x: e.clientX, y: e.clientY, ws }); }}
              onAskDelete={setConfirmDeleteWs}
              name={groupCreateName}
              onName={setGroupCreateName}
              deadline={groupCreateDeadline}
              onDeadline={setGroupCreateDeadline}
              creating={groupCreateLoading}
              onCreate={createGroup}
            />
          )}

          {/* STUDENT REPORTS — lecturer overview grouped by class/section */}
          {activeTab === 'reports' && isLecturer && (
            <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', color: darkMode ? '#9a9a9a' : '#666' }}>Loading reports…</div>}>
              <ReportsPanel
                submissions={sortedSubmissions}
                groups={shownGroups.filter((g) => (g.lecturerIds || []).includes(currentUser?.uid))}
                nameOf={(groupId, uid, name) => namerOf(groupId)(uid, name)}
                darkMode={darkMode}
              />
            </Suspense>
          )}

          {/* SUBMISSIONS */}
          {activeTab === 'storage' && (
            <StoragePanel
              submissions={sortedSubmissions}
              workspaces={shownGroups}
              isLecturer={isLecturer}
              darkMode={darkMode}
              selectedSubmission={selectedSubmission}
              onSelectSubmission={(sub, isSelected) => {
                setSelectedSubmission(isSelected ? null : sub);
                if (!isSelected) {
                  if (isLecturer) markBack();
                  setActiveWorkspaceId(sub.workspaceId);
                  setSelectedGroup(sub.workspaceId);
                  // Lecturer: open the AI Report review screen for this submission.
                  if (isLecturer) {
                    setActiveTab('aiReport');
                  }
                }
              }}
              onOpenReport={(sub) => {
                markBack();
                setSelectedSubmission(sub);
                setActiveWorkspaceId(sub.workspaceId);
                setSelectedGroup(sub.workspaceId);
                setActiveTab('aiReport');
              }}
              onMarkReviewed={async (sub) => {
                await updateSubmissionStatus(sub.id, 'reviewed');
                setSelectedSubmission(sub);
                pushToast('Marked as reviewed');
              }}
              onDelete={async (sub) => {
                try {
                  await deleteSubmission(sub.id);
                  if (selectedSubmission?.id === sub.id) setSelectedSubmission(null);
                  pushToast('Submission deleted');
                } catch (err) {
                  pushToast(err.message || 'Could not delete submission');
                }
              }}
              pushToast={pushToast}
            />
          )}

          {/* COURSES (step 1.7) */}
          {activeTab === 'courses' && (
            <CoursesPanel
              api={courseApi}
              language={language}
              darkMode={darkMode}
              isLecturer={isLecturer}
              uid={currentUser?.uid}
              pushToast={pushToast}
              onClassJoined={refreshProfile}
              openCourseId={openCourseId}
              onOpenCourse={setOpenCourseId}
              onOpenWorkspace={(id) => {
                markBack();
                setActiveWorkspaceId(id);
                setSelectedGroup(id);
                setActiveTab('drive');
              }}
            />
          )}

          {/* MY PROGRESS — students (PEER-57) */}
          {activeTab === 'progress' && isLecturer && (
            <Suspense fallback={<p role="status">Loading progress…</p>}>
              <LecturerProgress groups={shownGroups} submissions={submissions} uid={currentUser?.uid} darkMode={darkMode}
                nameOf={(groupId, uid, name) => namerOf(groupId)(uid, name)} />
            </Suspense>
          )}
          {activeTab === 'progress' && !isLecturer && (
            <ProgressPanel
              uid={currentUser?.uid}
              groups={availableGroups}
              submissions={submissions}
              darkMode={darkMode}
              onOpenWorkspace={(id) => {
                markBack();
                setActiveWorkspaceId(id);
                setSelectedGroup(id);
                setActiveTab('drive');
              }}
            />
          )}

          {/* CALENDAR */}
          {activeTab === 'calendar' && (
            <CalendarPanel
              workspaces={shownGroups}
              darkMode={darkMode}
              isLecturer={isLecturer}
              onOpenWorkspace={(w) => {
                markBack();
                setActiveWorkspaceId(w.id);
                setSelectedGroup(w.id);
                setActiveTab('drive');
              }}
            />
          )}

        </div>
      </div>
      
      {settingsTab && (
        <SettingsPanel
          user={currentUser}
          initialTab={settingsTab}
          theme={theme}
          language={language}
          onPreferences={savePreferences}
          onShowTour={tour.enabled ? () => { setSettingsTab(null); tour.again(); } : null}
          onClose={() => setSettingsTab(null)}
          darkMode={darkMode}
        />
      )}
      {showDemo && !settingsTab && currentUser?.emailVerified !== false && (
        <Suspense fallback={null}>
          {demoStep === 'intro' ? (
            <WelcomeIntro
              role={isLecturer ? 'lecturer' : 'student'}
              name={currentUser?.name}
              darkMode={darkMode}
              onStart={() => setDemoStep('spotlight')}
              onSkip={finishDemo}
            />
          ) : (
            <SpotlightTour role={isLecturer ? 'lecturer' : 'student'} darkMode={darkMode} onDone={finishDemo} />
          )}
        </Suspense>
      )}
      {tour.show && !onboarding.enabled && !settingsTab && currentUser?.emailVerified !== false && (
        <Suspense fallback={null}>
          <FirstTour role={isLecturer ? 'lecturer' : 'student'} darkMode={darkMode} onDone={tour.done} />
        </Suspense>
      )}
      {offerEditorTour && !editorTour && !practice && !showDemo && activeTab === 'editor' && openFile && (
        <Suspense fallback={null}>
          <EditorTourInvite darkMode={darkMode} onStart={() => setEditorTour(true)} onLater={onboarding.seeTips} onPractice={() => { onboarding.seeTips(); setPractice(true); }} />
        </Suspense>
      )}
      {editorTour && activeTab === 'editor' && openFile && !showDemo && (
        <Suspense fallback={null}>
          <SpotlightTour steps={EDITOR_TOUR} label="Editor tour" darkMode={darkMode} onDone={finishEditorTour} lastAction={{ label: 'Open the practice page', run: () => setPractice(true) }} />
        </Suspense>
      )}
      {practice && (
        <Suspense fallback={null}>
          <PracticeEditor darkMode={darkMode} onClose={() => setPractice(false)} />
        </Suspense>
      )}
      {helpTour && !showDemo && (
        <Suspense fallback={null}>
          <SpotlightTour key={helpTour.id} steps={helpTour.steps} label={helpTour.label} darkMode={darkMode} onDone={() => { helpTour.onDone?.(); setHelpTour(null); }} />
        </Suspense>
      )}
      {isLecturer && onboarding.enabled && !onboarding.markingSeen && activeTab === 'storage' && !showDemo && !helpTour && (
        <Suspense fallback={null}>
          <TourInvite
            label="Marking tour"
            clip="grade"
            title="New to marking?"
            body="A short tour from a hand-in to releasing grades: the AI Report, who wrote what, the suggested grade, anonymous marking and your final say."
            darkMode={darkMode}
            onStart={startMarkingTour}
            onLater={onboarding.seeMarking}
          />
        </Suspense>
      )}

      <Toast toasts={toasts} darkMode={darkMode} onDismiss={dismissToast} />
    </div>
   </Suspense>
  );
};

// College admins and super admins get their own layout (src/admin); it mounts instead of the
// student/lecturer dashboard, so none of that dashboard's listeners run for them.
const AdminApp = lazy(() => import('../admin/AdminApp'));

function Dashboard() {
  const { isCollegeAdmin, isSuperAdmin } = useAuth();
  if (isCollegeAdmin || isSuperAdmin) {
    return (
      <Suspense fallback={null}>
        <AdminApp />
      </Suspense>
    );
  }
  return <PeerlyticsDashboard />;
}

export default Dashboard;
