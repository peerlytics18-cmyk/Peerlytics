import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  createVersionEntry,
  getDefaultFileContent,
  isStudentWorkspaceFile,
  newFileFromType,
  renderVersionContent,
  CHANGE_TYPE_LABELS,
} from '../utils/workspaceHelpers';
import WorkspaceEditor from './WorkspaceEditor';
import Dialog, { ConfirmDialog } from './Dialog';
import ReportCard from './ReportCard';
import SheetsEditor from './SheetsEditor';
import SlidesEditor from './SlidesEditor';
import { submitWork } from '../api';
import { useFlag } from '../flags/FlagsProvider';
import { AiOffNotice } from './AiOffNotice';
import {
  getReportByFileId,
  subscribeWorkspace,
  saveWorkspaceFile,
  persistOpenFile,
  savePageSetup,
  saveRef,
  ensureWorkspaceFolders,
  deleteWorkspaceFile,
  renameWorkspaceFile,
  saveWorkspaceFolder,
  deleteWorkspaceFolder,
  saveDocumentContent,
  getDocumentContent,
  addInlineFeedback,
  subscribeInlineFeedback,
  deleteInlineFeedback,
  saveDocumentVersion,
  subscribeFileVersions,
  subscribePasteEvents,
  incrementMemberMetric,
  savePasteEvent,
  bumpMemberActivity,
  subscribeDocumentContent,
  savePresence,
  subscribePresence,
  removePresence,
  getUserProfile,
  inviteMemberByEmail,
  inviteLecturerByEmail,
  saveSnapshot,
  getSnapshotImages,
} from '../firebase/firestoreService';
import { classifyPasteDelta, buildPasteRanges } from '../utils/pasteDetection';
import { detectContentDifficulty } from '../utils/difficultyDetection';
import { gradeSubmission, writingChecked, writingFromReport } from '../utils/behaviorGrade';
import { logger } from '../utils/logger';
import { deadlineStage } from '../deadlines/effectiveDeadline';
import { liveCollab, useCollab } from '../collab/useCollab';
import { useSections } from '../collab/useSections';
import { useSectionDocs } from '../collab/useSectionDocs';
import { useTrackingQueue } from '../collab/useTrackingQueue';
import { useLiveEditors } from '../editor/useLiveEditors';
import { docStatus, wordCount } from '../editor/docStatus';
import { useGroupTasks } from '../hooks/useGroupTasks';
import { taskCounts } from '../utils/tasks';
import { DEFAULT_RUBRIC } from '../courses/rubric';
import SectionTabBar from '../editor/SectionTabBar';
import { toggleApa } from '../utils/pageSetup';
import { normalizeRefs } from '../utils/citations';
import { FIRST_SECTION_ID } from '../utils/sections';
import { useComments } from '../comments/useComments';
import { makeSnapshot } from '../versions/snapshots';
import MergePreview from '../editor/MergePreview';
import DownloadMenu from '../editor/DownloadMenu';
import { printWholeDocument } from '../editor/exportDocument';
import DocStatusStrip from '../editor/DocStatusStrip';
import { canChangeItem, cleanName, MAX_NAME } from '../utils/ownership';
import '../editor/doc-shell.css';
import '../editor/doc-dark.css';
import '../editor/editor-experience.css';


const PASTE_MSG = 'Large content pasted in short time';

function DraftRecovery({ storageKey, savedHtml, onRecover }) {
  const [review, setReview] = useState(false);
  const [draft, setDraft] = useState(() => {
    try {
      const copy = JSON.parse(localStorage.getItem(storageKey) || 'null');
      return copy?.html && copy.html !== savedHtml ? copy : null;
    } catch { return null; }
  });
  if (!draft) return null;
  return (
    <div className="pe-recovery" role="status">
      <span>A local draft is available on this device.</span>
      <button type="button" onClick={() => setReview(true)}>Review local draft</button>
      <button type="button" onClick={() => setDraft(null)}>Dismiss</button>
      {review && <ConfirmDialog title="Restore local draft?" confirmLabel="Restore draft" onClose={() => setReview(false)}
        onConfirm={() => { onRecover(draft); setReview(false); setDraft(null); }}>
        <p>This replaces the text currently open in the editor.</p>
        <pre className="pe-recovery-preview">{draft.text || 'This draft has no plain text preview.'}</pre>
      </ConfirmDialog>}
    </div>
  );
}

const HIGHLIGHT_STYLES = {
  paste: { background: 'rgba(231, 76, 60, 0.35)', color: '#b71c1c', borderBottom: '2px solid #e74c3c' },
  insert: { background: 'rgba(46, 204, 113, 0.35)', color: '#1b5e20', borderBottom: '2px solid #2ecc71' },
  normal: {},
};

function VersionContentPreview({ version, darkMode }) {
  const parts = renderVersionContent(version.content, version);
  return (
    <div
      style={{
        fontFamily: '"Times New Roman", Times, serif',
        fontSize: 13,
        lineHeight: 1.7,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        padding: 12,
        background: darkMode ? '#121212' : '#fff',
        borderRadius: 8,
        border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
        maxHeight: 160,
        overflowY: 'auto',
      }}
    >
      {parts.map((part, i) => (
        <span key={i} style={HIGHLIGHT_STYLES[part.kind] || HIGHLIGHT_STYLES.normal}>
          {part.text}
        </span>
      ))}
    </div>
  );
}

function VersionHistoryPanel({ versions, darkMode, selectedId, onSelect }) {
  return (
    <div
      style={{
        borderTop: '1px solid #d4d4d4',
        background: darkMode ? '#262626' : '#f7f7f7',
        maxHeight: 280,
        overflowY: 'auto',
        padding: '12px 16px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 13, color: darkMode ? '#ededed' : '#333' }}>Version History</strong>
        <div style={{ display: 'flex', gap: 12, fontSize: 10, color: darkMode ? '#9a9a9a' : '#666', flexWrap: 'wrap' }}>
          <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 4, verticalAlign: 'middle', ...HIGHLIGHT_STYLES.paste }} /> Large paste</span>
          <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 4, verticalAlign: 'middle', ...HIGHLIGHT_STYLES.insert }} /> Small paste / edits</span>
          <span style={{ fontStyle: 'italic' }}>Lecturer view only</span>
        </div>
      </div>
      {versions.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>No versions yet. Edits and pastes are tracked automatically.</p>
      ) : (
        versions.map((v) => {
          const isSelected = selectedId === v.id;
          const typeLabel = v.type === 'paste'
            ? (CHANGE_TYPE_LABELS[v.changeType] || 'Paste')
            : v.type === 'edit'
              ? (CHANGE_TYPE_LABELS[v.changeType] || 'Edit')
              : CHANGE_TYPE_LABELS[v.changeType] || v.changeType;
          const typeColor =
            v.changeType === 'paste-large' || v.changeType === 'paste'
              ? '#e74c3c'
              : v.changeType === 'paste-small'
                ? '#2ecc71'
                : v.changeType === 'import'
                  ? '#9b59b6'
                  : v.changeType === 'open'
                    ? '#3498db'
                    : '#1D9E75';
          return (
            <div
              key={v.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(isSelected ? null : v.id)}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(isSelected ? null : v.id)}
              style={{
                marginBottom: 10,
                padding: 10,
                borderRadius: 8,
                cursor: 'pointer',
                border: `1px solid ${isSelected ? '#1D9E75' : darkMode ? '#2e2e2e' : '#ddd'}`,
                background: isSelected ? (darkMode ? 'rgba(29,158,117,0.15)' : 'rgba(29,158,117,0.08)') : darkMode ? '#151a2e' : '#fff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                <div>
                  <span style={{ fontWeight: 600, fontSize: 12, color: '#1D9E75' }}>{v.user}</span>
                  <span style={{ fontSize: 11, color: darkMode ? '#9a9a9a' : '#888', marginLeft: 8 }}>{v.displayTime}</span>
                </div>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 4,
                    background: `${typeColor}22`,
                    color: typeColor,
                    textTransform: 'uppercase',
                  }}
                >
                  {typeLabel}
                </span>
              </div>
              <div style={{ fontSize: 11, color: darkMode ? '#d4d4d4' : '#555', marginBottom: isSelected ? 8 : 0 }}>{v.summary}</div>
              {isSelected && v.content && <VersionContentPreview version={v} darkMode={darkMode} />}
            </div>
          );
        })
      )}
    </div>
  );
}

export default function WorkspacePanel({
  darkMode,
  onToggleDarkMode,
  onFileRenamed,
  currentUser,
  editableWorkspace = false,
  groupId,
  groupMembers,
  pushToast,
  pushActivity,
  deadline,
  // Set by the server once the deadline passes (backend/src/jobs/deadlines): no more edits.
  locked = false,
  createdDate,
  submissions = [],
  workspaceSubmissions = [],
  lecturerIds = [],
  // Made under a plan: the group can hand in. Free workspaces are for writing only.
  canSubmit = false,
  // False in an assignment's group: its lecturer decides who is in it.
  canInvite = true,
  // An individual assignment: one student, who submits their own work.
  individual = false,
  // What the server stored when the group handed in: { status, name, byName, at }.
  submission = null,
  // PEER-59: the lecturer hasn't released this group's grades, so the report shows none.
  gradesHidden = false,
  initialFile = null,
  // When true: editor renders inline (no fixed modal overlay) — used by the
  // 'editor' tab in the main dashboard to keep the sidebar/layout visible.
  inlineEditor = false,
  onEditorClose,
  // Shown under a document's title: e.g. "ADS101 · Group 1" (the workspace's name otherwise).
  workspaceLabel = '',
  onStartEditorTour,
  editorTourActive = false,
  // PEER-43: the assignment's Tasks weight, for the Tasks part of the student's suggested grade.
  tasksWeight = DEFAULT_RUBRIC.tasks,
  // PEER-50: { min, max } words the lecturer asked for, or null.
  wordGoal = null,
}) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  useEffect(() => {
    if (!focusMode) return undefined;
    const exit = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) setFocusMode(false); };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [focusMode]);
  const [folders, setFolders] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState(null);
  const [openFile, setOpenFile] = useState(initialFile);
  const [editorContent, setEditorContent] = useState('');
  const [pasteAlert, setPasteAlert] = useState(false);
  const [versionHistory, setVersionHistory] = useState({});
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState(null);
  const [lastEditedMeta, setLastEditedMeta] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [fileMenuId, setFileMenuId] = useState(null);
  const changeRef = useRef({ at: Date.now(), len: 0 });
  const contentBeforeEditRef = useRef('');
  const editorRef = useRef(null);
  const [editorHtml, setEditorHtml] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submissionReport, setSubmissionReport] = useState(null);
  const [submittedHtml, setSubmittedHtml] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [pasteEvents, setPasteEvents] = useState([]);
  const sessionStartRef = useRef(null);
  const remoteUpdateRef = useRef(false);
  // True once this user changed the open document. Until then there is nothing to save, and the
  // editor may still be empty because the text is loading: saving it would wipe the document.
  const docChangedRef = useRef(false);
  const bodyFileIdRef = useRef(null); // the file whose text is on screen or loading
  const isTypingRef = useRef(false);
  const typingTimerRef = useRef(null);
  // Timestamp of the last keystroke — used so time only accrues during ACTIVE writing.
  const lastTypedAtRef = useRef(0);
  // Active writing time (ms) accumulated this session, only while typing was recent.
  const activeMsRef = useRef(0);
  const lastTickRef = useRef(0);
  const IDLE_MS = 30000; // pause counting after 30s with no typing
  const [presenceUsers, setPresenceUsers] = useState([]);
  const [docPage, setDocPage] = useState({ current: 1, total: 1 });
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const aiAvailable = useFlag('ai_checks_available');
  const [submitType, setSubmitType] = useState('file'); // 'file' | 'folder'
  const [submitTargetId, setSubmitTargetId] = useState(null);
  // Google-Docs-style "Share" (add member) from the editor.
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareEmail, setShareEmail] = useState('');
  const [shareRole, setShareRole] = useState('member');
  const [sharing, setSharing] = useState(false);
  const userName = currentUser?.name || 'You';
  const readOnly = currentUser?.role === 'lecturer' && !editableWorkspace;
  const isStudent = currentUser?.role !== 'lecturer';
  const [deadlinePassed, setDeadlinePassed] = useState(() => deadlineStage(deadline) === 'closed');
  useEffect(() => {
    const check = () => setDeadlinePassed(deadlineStage(deadline) === 'closed');
    check();
    if (!deadline) return undefined;
    const id = setInterval(check, 1000);
    return () => clearInterval(id);
  }, [deadline]);
  const editingLocked = readOnly || locked || deadlinePassed;
  // Renaming and deleting a file are its owner's (utils/ownership.js, firestore.rules).
  const canChangeFile = (file) => canChangeItem(currentUser?.uid, file, { canWrite: !editingLocked });
  const [renaming, setRenaming] = useState(null); // { id, value, original, where: 'head' | 'list' }
  const renamingBusy = useRef(false);
  const renameFile = async () => {
    if (!renaming || renamingBusy.current) return;
    const name = cleanName(renaming.value);
    if (!name) {
      pushToast?.(`A name needs 1 to ${MAX_NAME} characters`);
      return;
    }
    if (name === renaming.original) {
      setRenaming(null);
      return;
    }
    renamingBusy.current = true;
    try {
      if (groupId) await renameWorkspaceFile(groupId, renaming.id, name);
      setOpenFile((f) => (f?.id === renaming.id ? { ...f, name } : f));
      onFileRenamed?.(renaming.id, name);
      setRenaming(null);
      pushToast?.('Renamed');
    } catch (err) {
      pushToast?.(err?.code === 'permission-denied' ? 'Only the person who made this file can rename it' : err.message || 'Rename failed');
    } finally {
      renamingBusy.current = false;
    }
  };

  // Live editing (step 2.2): student members on an open document, when yjs_enabled is on.
  // Anything else, or a collab server that can't be reached, keeps the old Firestore sync.
  const yjsEnabled = useFlag('yjs_enabled');
  // Offline editing (step 3.2): a copy on the device, and tracking events queued while offline.
  const offlineEnabled = useFlag('offline_enabled');
  const liveWanted = yjsEnabled && openFile?.type === 'document' && !editingLocked && !openFile?.submitted;
  // Sections (PEER-32, behind doc_tabs_enabled): each section is its own live document, and
  // the collab server lets only its owner and editors write in it. Without the flag the file
  // stays one live document.
  const docTabsFlag = useFlag('doc_tabs_enabled');
  const sectionsOn = liveWanted && docTabsFlag;
  const loadSeedHtml = async () => (await getDocumentContent(openFile.id))?.html || openFile.contentHtml || '';
  const collabState = useCollab({
    enabled: liveWanted && !sectionsOn,
    offline: offlineEnabled,
    groupId,
    fileId: openFile?.id,
    user: currentUser,
    loadSeedHtml,
  });
  const sectionList = useSections({ enabled: sectionsOn, groupId, fileId: openFile?.id, uid: currentUser?.uid });
  const sectionDocs = useSectionDocs({
    enabled: sectionsOn,
    offline: offlineEnabled,
    groupId,
    fileId: openFile?.id,
    user: currentUser,
    sections: sectionList.sections,
    loadSeedHtml,
  });
  const activeSection = sectionList.active;
  const sectionCollab = useMemo(() => (sectionsOn ? sectionDocs.docFor(sectionList.activeId) : null), [sectionsOn, sectionDocs, sectionList.activeId]);
  const liveState = sectionsOn ? sectionCollab || { status: 'off' } : collabState;
  const collab = liveCollab(liveState);
  // Sections still loading: show the saved copy without letting anyone type into it.
  const sectionsFailed = !!sectionList.error || ['refused', 'unavailable'].includes(sectionCollab?.status);
  const sectionsLoading = sectionsOn && !collab && !sectionsFailed;
  // Who else is in which section (cursor awareness).
  const awarenessList = useMemo(
    () => (sectionsOn ? sectionDocs.awarenessOf : collab?.provider?.awareness ? [{ id: 'default', awareness: collab.provider.awareness }] : []),
    [sectionsOn, sectionDocs.awarenessOf, collab?.provider?.awareness]
  );
  const liveEditors = useLiveEditors(awarenessList);
  const sectionMembers = useMemo(
    () =>
      (groupMembers || [])
        .filter((m) => (m.uid || m.id) && m.id !== 'self' && String(m.role || '').toLowerCase() !== 'lecturer')
        .map((m) => ({ id: m.uid || m.id, name: m.name || 'Member' })),
    [groupMembers]
  );
  // Classic autosave (without live editing): 'saved' | 'pending' | 'saving' | 'error'.
  const [saveState, setSaveState] = useState('saved');
  const [browserOnline, setBrowserOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setBrowserOnline(true);
    const off = () => setBrowserOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  useEffect(() => setSaveState('saved'), [openFile?.id]);
  const docxExportEnabled = useFlag('docx_export_enabled');
  // PEER-68: 'word' | 'pdf' | 'print' while that download is being made.
  const [downloading, setDownloading] = useState(null);
  const downloadingDocx = downloading === 'word';
  // The document screen shows the editor ('write') or the whole merged document ('preview').
  const [docView, setDocView] = useState('write');
  const [previewData, setPreviewData] = useState(null);
  // Inline feedback (step 4.6): lecturer comments on a submitted document; the group reads them.
  const [inlineFeedback, setInlineFeedback] = useState([]);
  useEffect(() => {
    if (!groupId || !openFile?.id || !openFile.submitted) {
      setInlineFeedback([]);
      return undefined;
    }
    return subscribeInlineFeedback(groupId, openFile.id, setInlineFeedback);
  }, [groupId, openFile?.id, openFile?.submitted]);
  const feedback = openFile?.submitted
    ? {
        items: inlineFeedback,
        canComment: readOnly,
        currentUid: currentUser?.uid,
        onAdd: (quote, comment) =>
          addInlineFeedback(groupId, {
            fileId: openFile.id,
            quote,
            comment,
            lecturerId: currentUser.uid,
            lecturerName: userName,
          }),
        onDelete: (id) => deleteInlineFeedback(groupId, id).catch(() => pushToast?.('Could not delete the comment')),
      }
    : null;

  const tracking = useTrackingQueue({
    enabled: offlineEnabled,
    uid: currentUser?.uid,
    isOnline: () => !collab || collab.online !== false,
    senders: {
      metric: ({ groupId: gid, ...counts }) => incrementMemberMetric(gid, currentUser.uid, counts),
      version: ({ groupId: gid, fileId, entry }) => saveDocumentVersion(gid, fileId, entry),
      paste: ({ groupId: gid, ...event }, at) => savePasteEvent(gid, { ...event, timestamp: at }),
    },
  });

  // Esc closes the submit modal (Enter-to-submit is handled on the email field, which
  // also enforces the required-email validation).
  useEffect(() => {
    if (!showSubmitModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); setShowSubmitModal(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showSubmitModal]);

  const EDITOR_APP = {
    document: { label: 'Document', titleBg: '#fff', titleColor: '#1a2e24', barBg: '#f5faf7', accent: '#1d9e75', canvasBg: '#e8eeeb', statusBg: '#fff', statusColor: '#5f6f66' },
    spreadsheet: { label: 'Spreadsheet', titleBg: '#217346', titleColor: '#fff', barBg: '#e8f5e9', accent: '#217346', canvasBg: '#fff', statusBg: '#217346', statusColor: '#fff' },
    presentation: { label: 'Presentation', titleBg: '#d24726', titleColor: '#fff', barBg: '#fce8e6', accent: '#d24726', canvasBg: '#3b3b3b', statusBg: '#b7472a', statusColor: '#fff' },
    code: { label: 'Code', titleBg: '#202124', titleColor: '#e8eaed', barBg: '#303134', accent: '#8ab4f8', canvasBg: '#1e1e1e', statusBg: '#202124', statusColor: '#9aa0a6' },
  };

  // A file opened from the Files page arrives as initialFile: show it with its saved text.
  useEffect(() => {
    if (!initialFile) return;
    if (initialFile.id !== openFile?.id) setOpenFile(initialFile);
    loadFileBody(initialFile);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile?.id]);

  useEffect(() => {
    if (!groupId) return undefined;
    return subscribeWorkspace(groupId, (next) => {
      setFolders(next);
      setSelectedFolderId((cur) => cur || next[0]?.id || null);
    });
  }, [groupId]);

  // Workspace-level lock: when ANY member submits a file, its `submitted` flag is
  // persisted to Firestore. Sync that into the open file so the editor becomes
  // read-only for EVERY member (not just the one who submitted).
  useEffect(() => {
    if (!openFile?.id) return;
    // Include ROOT-level files (desktop model: files with no folderId live outside any
    // folder), otherwise a submitted root file would never lock on the editor side.
    const all = [...folders.flatMap((f) => f.files || []), ...(folders.rootFiles || [])];
    const live = all.find((f) => f.id === openFile.id);
    if (live && live.submitted && !openFile.submitted) {
      setOpenFile((cur) => (cur && cur.id === openFile.id ? { ...cur, submitted: true } : cur));
    }
  }, [folders, openFile?.id, openFile?.submitted]);

  useEffect(() => {
    if (!groupId) return;
    ensureWorkspaceFolders(groupId).catch((err) => {
      logger.error('[ensureWorkspaceFolders]', err);
    });
  }, [groupId]);

  // NOTE: initial content is loaded in the file-open effect (getDocumentContent),
  // and live remote sync is handled by the "Real-time document content sync"
  // effect below (which guards against self-echo + active typing). A second
  // unguarded subscription here used to re-apply the doc on every change —
  // including the user's own echoed writes — which reset the cursor mid-type
  // (dropped spaces / cursor jumps) and fought the real-time sync. Removed.

  // Subscribe to paste events for the open file — for BOTH students and lecturers.
  // (Previously this only ran for the lecturer/read-only view, so at student submit
  // time pasteEvents was always [], meaning no paste flags/penalties were ever sent.)
  useEffect(() => {
    if (!groupId || !openFile?.id) {
      setPasteEvents([]);
      return undefined;
    }
    return subscribePasteEvents(groupId, openFile.id, setPasteEvents);
  }, [groupId, openFile?.id]);

  // Active-writing time tracker. Counts elapsed time ONLY when the student typed within
  // the last IDLE_MS — so opening the doc and walking away does not accrue time. Active
  // milliseconds are accumulated and flushed to Firestore as whole minutes; the leftover
  // fraction is written on unmount so short/exact sessions are preserved.
  useEffect(() => {
    if (!openFile?.id || readOnly) return undefined;
    activeMsRef.current = 0;
    // A new file starts a new timing session; typing in the previously opened file must not
    // make the first idle interval here look active.
    lastTypedAtRef.current = 0;
    lastTickRef.current = Date.now();
    let flushedMin = 0;

    const TICK_MS = 10000;
    const accrue = (now) => {
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      // Only credit this interval if typing happened within the idle window.
      if (now - lastTypedAtRef.current <= IDLE_MS) {
        activeMsRef.current += delta;
      }
      const totalMin = activeMsRef.current / 60000;
      const wholeToFlush = Math.floor(totalMin) - flushedMin;
      if (wholeToFlush >= 1 && groupId && currentUser?.uid) {
        flushedMin += wholeToFlush;
        tracking.track('metric', { groupId, timeSpent: wholeToFlush }).catch(() => {});
        bumpMemberActivity(groupId, currentUser.uid).catch(() => {});
      }
    };
    const interval = setInterval(() => accrue(Date.now()), TICK_MS);

    return () => {
      clearInterval(interval);
      // Include the active tail since the last interval tick (often the final few seconds).
      accrue(Date.now());
      if (groupId && currentUser?.uid) {
        // Flush the leftover active fraction below the last whole minute already written.
        const remainder = activeMsRef.current / 60000 - flushedMin;
        if (remainder > 0) {
          tracking.track('metric', { groupId, timeSpent: remainder }).catch(() => {});
        }
      }
    };
  }, [openFile?.id, readOnly, groupId, currentUser?.uid, tracking]);

  useEffect(() => {
    if (!groupId || !openFile?.id) return undefined;
    return subscribeFileVersions(groupId, openFile.id, (versions) => {
      setVersionHistory((vh) => ({ ...vh, [openFile.id]: versions }));
    });
  }, [groupId, openFile?.id]);

  // Real-time document content sync between members + lecturer. Guards against
  // overwriting while the local user is typing, and ignores the user's own echoed writes.
  useEffect(() => {
    if (!openFile?.id || openFile.type !== 'document') return undefined;
    return subscribeDocumentContent(openFile.id, (docData) => {
      if (!docData) return;
      if (isTypingRef.current) return; // don't overwrite while typing
      const incomingHtml = docData.html || '';
      if (incomingHtml && docData.userId !== currentUser?.uid) {
        remoteUpdateRef.current = true;
        editorRef.current?.setContent?.(incomingHtml);
        setEditorHtml(incomingHtml);
        remoteUpdateRef.current = false;
      }
    });
  }, [openFile?.id, openFile?.type, currentUser?.uid]);

  // Presence — track who's editing the same file
  useEffect(() => {
    if (!groupId || !openFile?.id || !currentUser?.uid) return undefined;
    savePresence(groupId, currentUser.uid, {
      displayName: userName,
      fileId: openFile.id,
      fileName: openFile.name,
    }).catch(() => {});
    const unsub = subscribePresence(groupId, openFile.id, (users) => {
      setPresenceUsers(users.filter((u) => u.id !== currentUser.uid));
    });
    const heartbeat = setInterval(() => {
      savePresence(groupId, currentUser.uid, {
        displayName: userName,
        fileId: openFile.id,
        fileName: openFile.name,
      }).catch(() => {});
    }, 12000);
    return () => {
      clearInterval(heartbeat);
      removePresence(groupId, currentUser.uid).catch(() => {});
      unsub();
    };
  }, [groupId, openFile?.id, openFile?.name, currentUser?.uid, userName]);

  // Remind before the deadline and save one last time just before it. After it firestore.rules
  // refuse every write, and the server hands in what is saved (backend/src/jobs/deadlines).
  const remindedRef = useRef(new Set());
  useEffect(() => {
    if (!deadline || !openFile || readOnly) return undefined;
    const what = canSubmit ? 'What is saved is submitted automatically at the deadline.' : 'After it, this workspace is read-only.';
    const remind = (key, text) => {
      if (remindedRef.current.has(key)) return;
      remindedRef.current.add(key);
      pushToast?.(text);
    };
    const check = () => {
      if (openFile.submitted || submission?.status === 'done') return;
      const stage = deadlineStage(deadline);
      const left = new Date(deadline) - Date.now();
      if (stage === 'closed') return;
      if (stage === 'save') {
        remind(`save ${deadline}`, `The deadline is in a moment. Saving your work. ${what}`);
        window.dispatchEvent(new Event('peerlytics:flush'));
      } else if (left <= 30 * 60_000) remind(`30 ${deadline}`, `The deadline is in less than 30 minutes. ${what}`);
      else if (left <= 60 * 60_000) remind(`60 ${deadline}`, `The deadline is in less than an hour. ${what}`);
    };
    check();
    const id = setInterval(check, 15_000);
    return () => clearInterval(id);
  }, [deadline, openFile, readOnly, canSubmit, submission?.status, pushToast]);

  const persistFile = useCallback(
    async (file, contentOverride, { create = false } = {}) => {
      if (!groupId || !file) return;
      try {
        await persistOpenFile(groupId, currentUser?.uid, file, {
          html: contentOverride?.html ?? file.contentHtml ?? '',
          text: contentOverride?.text ?? file.content ?? '',
          create,
        });
      } catch (err) {
        logger.error('[persistFile]', err);
        pushToast?.(err.message || 'Could not save file to cloud');
        throw err;
      }
    },
    [groupId, currentUser?.uid, pushToast]
  );

  const handleShareInvite = useCallback(async () => {
    const email = shareEmail.trim();
    if (!email) { pushToast?.('Enter an email'); return; }
    setSharing(true);
    try {
      const inviter = { invitedByName: currentUser?.name, invitedByUid: currentUser?.uid, workspaceName: openFile?.name };
      if (shareRole === 'lecturer') { await inviteLecturerByEmail(groupId, email, inviter); pushToast?.('Lecturer invited — they were notified'); }
      else { await inviteMemberByEmail(groupId, email, inviter); pushToast?.('Member added — they were notified'); }
      setShareEmail(''); setShowShareModal(false);
    } catch (err) { pushToast?.(err.message || 'Could not add member'); }
    finally { setSharing(false); }
  }, [shareEmail, shareRole, groupId, currentUser, openFile, pushToast]);

  // Esc closes the share modal; Enter on the email field submits.
  useEffect(() => {
    if (!showShareModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); setShowShareModal(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showShareModal]);

  const saveOpenFileNow = useCallback(async () => {
    if (!openFile || readOnly || !groupId) return;
    if (openFile.type === 'document' && !docChangedRef.current) return;
    const html = openFile.type === 'document' ? (editorRef.current?.getHTML?.() ?? editorHtml) : '';
    const text = openFile.type === 'document' ? (editorRef.current?.getText?.() ?? editorContent) : editorContent;
    await persistFile(
      { ...openFile, lastEditedBy: userName, lastEditedAt: Date.now() },
      { html, text }
    );
  }, [openFile, readOnly, groupId, editorHtml, editorContent, persistFile, userName]);

  const selectedFolder = folders.find((f) => f.id === selectedFolderId) || folders[0] || null;
  const allFiles = selectedFolder?.files ?? [];
  // A lecturer (read-only) should see a file if it was student-authored OR if it has actually
  // been submitted to them — keying only on createdBy/lastEditedBy hid submitted files that
  // lacked that metadata, so the submission never appeared in the lecturer's workspace.
  const submittedFileIds = new Set(
    (workspaceSubmissions || []).flatMap((s) => [s.fileId, s.folderId].filter(Boolean))
  );
  const files = readOnly
    ? allFiles.filter((f) => isStudentWorkspaceFile(f, userName) || submittedFileIds.has(f.id) || f.submitted)
    : allFiles;

  const saveVersion = useCallback(
    (fileId, summary, opts = {}) => {
      const changeType = opts.changeType || 'edit';
      const type = changeType.startsWith('paste') ? 'paste' : changeType === 'import' ? 'edit' : 'edit';
      const entry = { ...createVersionEntry(userName, summary, opts), type };
      setVersionHistory((vh) => ({ ...vh, [fileId]: [entry, ...(vh[fileId] || [])].slice(0, 25) }));
      if (groupId) tracking.track('version', { groupId, fileId, entry }).catch(() => {});
    },
    [userName, groupId, tracking]
  );

  const triggerPaste = useCallback(
    (pasteRanges, newContent, changeType = 'paste-large', pastedText = null) => {
      const isLarge = changeType === 'paste-large';
      setPasteAlert(true);
      pushActivity?.(userName, isLarge ? PASTE_MSG : 'Small paste detected');
      // The actual pasted fragment — used for accurate highlighting + author attribution.
      // Keep the full block (capped generously) so the whole paste highlights, not just part.
      const snippet = (pastedText || '').slice(0, 20000)
        || newContent.slice(pasteRanges?.[0]?.start ?? 0);
      if (openFile?.id) {
        const summary = isLarge ? 'Large paste (red flag)' : 'Small paste (green)';
        saveVersion(openFile.id, summary, {
          changeType,
          content: newContent,
          previousContent: contentBeforeEditRef.current,
          pasteRanges,
          pastedText: snippet,
        });
        if (groupId && currentUser?.uid) {
          tracking.track('paste', {
            groupId,
            fileId: openFile.id,
            userId: currentUser.uid,
            userName,
            changeType,
            pasteRanges,
            contentSnippet: snippet,
          }).catch(() => {});
        }
      }
      setTimeout(() => setPasteAlert(false), 6000);
    },
    [userName, pushActivity, openFile, saveVersion, groupId, currentUser?.uid, tracking]
  );

  // Put a file's saved text on screen. Returns the text stored on the file itself.
  const loadFileBody = (file) => {
    docChangedRef.current = false;
    bodyFileIdRef.current = file.id;
    const initial = file.content ?? getDefaultFileContent(file.type);
    const initialHtml =
      file.contentHtml ||
      (file.type === 'document' && initial && !initial.startsWith('<')
        ? `<p>${initial.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`
        : initial);
    setEditorContent(initial);
    setEditorHtml(initialHtml);
    contentBeforeEditRef.current = initial;
    setSubmissionReport(null);

    // Lecturers view the FROZEN submitted snapshot (always readable from the submission
    // doc) so the workspace shows the content even when the live document read is gated.
    const submittedSnap = readOnly
      ? (workspaceSubmissions || []).find((s) => s.fileId === file.id || s.folderId === file.id)?.documentContent
      : null;
    if (submittedSnap && (submittedSnap.html || submittedSnap.text)) {
      if (submittedSnap.text) { setEditorContent(submittedSnap.text); contentBeforeEditRef.current = submittedSnap.text; }
      if (submittedSnap.html) { setEditorHtml(submittedSnap.html); editorRef.current?.setContent?.(submittedSnap.html); }
    } else if (file.type === 'document') {
      getDocumentContent(file.id).then((doc) => {
        // Another file was opened meanwhile, or the user already started writing.
        if (bodyFileIdRef.current !== file.id || docChangedRef.current) return;
        if (doc?.text) {
          setEditorContent(doc.text);
          contentBeforeEditRef.current = doc.text;
        }
        if (doc?.html) {
          setEditorHtml(doc.html);
          editorRef.current?.setContent?.(doc.html);
        }
      }).catch(() => {});
    }
    return initial;
  };

  const openFileHandler = (file) => {
    // Allow the lecturer to open student-authored OR submitted files (mirrors the `files`
    // filter above) so a submission they can see in the list is also openable.
    const isOpenable =
      isStudentWorkspaceFile(file, userName) || submittedFileIds.has(file.id) || file.submitted;
    if (readOnly && !isOpenable) {
      pushToast?.('You can only view student-submitted files');
      return;
    }
    setOpenFile(file);
    setIsMinimized(false);
    setIsMaximized(false);
    setPasteAlert(false);
    setShowVersionHistory(false);
    setSelectedVersionId(null);
    changeRef.current = { at: Date.now(), len: 0 };
    const initial = loadFileBody(file);
    pushActivity?.(userName, readOnly ? `viewed ${file.name}` : `opened ${file.name}`);
    if (!readOnly) {
      saveVersion(file.id, 'Opened file', { changeType: 'open', content: initial, previousContent: '' });
    }
    if (file.submitted) {
      getReportByFileId(file.id).then((r) => r && setSubmissionReport(r));
    }
  };

  const autosaveTimerRef = useRef(null);

  const handleEditorChange = useCallback(({ html, text, remote = false }) => {
    setEditorHtml(html);
    setEditorContent(text);
    // Another member's live edit: their own client records and saves it.
    if (remote) return;
    docChangedRef.current = true;
    if (openFile?.id) {
      setLastEditedMeta((m) => ({ ...m, [openFile.id]: { user: userName, timestamp: Date.now() } }));
    }
    if (readOnly || !openFile || !groupId) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    setSaveState('pending');
    autosaveTimerRef.current = setTimeout(() => {
      setSaveState('saving');
      persistFile(
        { ...openFile, lastEditedBy: userName, lastEditedAt: Date.now() },
        { html, text }
      )
        .then(() => setSaveState((s) => (s === 'saving' ? 'saved' : s)))
        .catch(() => setSaveState('error'));
    }, 1200);
  }, [openFile, userName, readOnly, groupId, persistFile]);

  useEffect(() => {
    const onFlush = () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      saveOpenFileNow().catch(() => {});
    };
    window.addEventListener('peerlytics:flush', onFlush);
    return () => window.removeEventListener('peerlytics:flush', onFlush);
  }, [saveOpenFileNow]);

  useEffect(() => () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
  }, []);

  const handedIn = openFile?.submitted || submission?.status === 'done';

  // Hand in this file, or a folder with several. The server reads the saved text, so it is saved
  // first; it decides whether the group may submit and answers with the report.
  const handIn = async () => {
    const isFolder = submitType === 'folder';
    const folder = isFolder ? folders.find((f) => f.id === submitTargetId) : null;
    if (isFolder && !folder) { pushToast?.('Choose a folder first'); return; }
    const isOpenDocument = openFile?.type === 'document';
    const html = isOpenDocument ? (editorRef.current?.getHTML?.() ?? editorHtml) : '';
    setSubmitting(true);
    try {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      await saveOpenFileNow();
      const { report } = await submitWork(groupId, {
        type: submitType,
        id: isFolder ? folder.id : openFile.id,
      });
      setSubmissionReport(report);
      // What the server handed in, which may be newer than this browser's copy.
      setSubmittedHtml(report.documentContent?.html ?? (isFolder ? '' : html));
      if (!isFolder || (folder.files || []).some((f) => f.id === openFile.id)) setOpenFile((cur) => ({ ...cur, submitted: true }));
      setShowSubmitModal(false);
      setShowReportModal(true);
      pushToast?.(report.aiEvaluation === 'unavailable'
        ? 'Submitted. The AI check was not available, so your lecturer grades it by hand.'
        : 'Submitted. Your lecturer can review it now.');
    } catch (err) {
      pushToast?.(err.message || 'Your work could not be submitted. It is saved; try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // The student's own grade for the post-submit report — uses the SAME behaviour grader as
  // the lecturer's Grading tab, so the number shown here matches what the lecturer sees
  // (instead of the backend's stale suggestedGrade).
  const groupTasks = useGroupTasks(groupId, !readOnly);
  const myReportGrade = useCallback((report) => {
    if (!writingChecked(report)) return null;
    const uid = currentUser?.uid;
    const mine = (report.analytics || []).find((a) => (a.uid || a.id) === uid) || {};
    const attribution = report.authorAttribution?.[uid] || null;
    const editCount = mine.edits || 0;
    const timeSpentSeconds = Math.round((mine.timeSpent || 0) * 60);
    const largePastes = attribution?.largePasteCount || 0;
    const pastePercentage = attribution?.pastePct
      ?? (editCount > 0 ? Math.min(100, Math.round((largePastes / editCount) * 100)) : 0);
    const aiProbability = ((report.scores?.aiUsageScore ?? 0) / 100) * ((attribution?.aiShare ?? 0) / 100);
    return gradeSubmission({
      writing: writingFromReport(report),
      timeSpentSeconds,
      editCount,
      pastePercentage,
      aiProbability,
      timeCapMinutes: 60, // default; the lecturer's configured cap is applied in their Grading view
      tasks: taskCounts(groupTasks, uid),
      tasksWeight,
    }).recommendedScore;
  }, [currentUser?.uid, groupTasks, tasksWeight]);

  const createFile = async (type) => {
    if (readOnly) {
      pushToast?.('Lecturers cannot create files');
      return;
    }
    const folder = selectedFolder || folders[0];
    if (!folder) {
      pushToast?.('Create a folder first');
      return;
    }
    const file = newFileFromType(type, folder.id, null, userName);
    file.lastEditedBy = userName;
    file.lastEditedAt = Date.now();
    try {
      await persistFile({ ...file, ownerName: userName }, { html: file.contentHtml || '', text: file.content || '' }, { create: true });
      pushToast?.('File saved to workspace');
      pushActivity?.(userName, `created ${file.name}`);
    } catch {
      pushToast?.('File could not be saved — check connection and try again');
    }
  };

  const createFolder = async () => {
    if (readOnly) {
      pushToast?.('Lecturers cannot create folders');
      return;
    }
    const id = `folder-${Date.now()}`;
    const folder = { id, name: `Folder ${folders.length + 1}`, files: [], order: folders.length, ownerId: currentUser?.uid };
    try {
      if (groupId) await saveWorkspaceFolder(groupId, folder);
      setSelectedFolderId(id);
      pushToast?.('Folder saved');
    } catch (err) {
      pushToast?.(err.message || 'Could not save folder');
    }
  };

  const onEditorChange = (e) => {
    if (readOnly) return;
    const val = e.target.value;
    const prev = editorContent;
    const delta = val.length - prev.length;
    const elapsed = Date.now() - changeRef.current.at;
    const isPaste = delta > 80 && (elapsed < 800 || delta > 120);

    if (isPaste) {
      const delta = val.length - prev.length;
      const changeType = classifyPasteDelta(delta) || 'paste-large';
      const pasteRanges = buildPasteRanges(prev.length, val.length);
      // Best-effort pasted fragment: the text added since the previous content.
      const added = val.startsWith(prev) ? val.slice(prev.length) : val;
      setEditorContent(val);
      triggerPaste(pasteRanges, val, changeType, added);
    } else {
      setEditorContent(val);
    }

    changeRef.current = { at: Date.now(), len: val.length };
    if (openFile?.id) {
      setLastEditedMeta((m) => ({ ...m, [openFile.id]: { user: userName, timestamp: Date.now() } }));
    }
  };

  const onBlurSave = () => {
    if (!openFile || readOnly) return;
    if (openFile.type === 'document' && !docChangedRef.current) return;
    const prev = contentBeforeEditRef.current;
    if (editorContent !== prev) {
      saveVersion(openFile.id, `Saved (${editorContent.length} characters)`, {
        changeType: 'edit',
        content: editorContent,
        previousContent: prev,
      });
      contentBeforeEditRef.current = editorContent;
    }
    const htmlSnap = openFile.type === 'document' ? editorHtml : undefined;
    setFolders((prevFolders) =>
      prevFolders.map((folder) => ({
        ...folder,
        files: folder.files.map((f) =>
          f.id === openFile.id
            ? {
                ...f,
                content: editorContent,
                contentHtml: htmlSnap ?? f.contentHtml,
                lastEditedBy: userName,
                lastEditedAt: Date.now(),
                modified: 'just now',
              }
            : f
        ),
      }))
    );
    const difficulty = detectContentDifficulty({
      text: editorContent,
      html: htmlSnap,
      type: openFile.type,
    });
    const updated = {
      ...openFile,
      content: editorContent,
      contentHtml: htmlSnap ?? openFile.contentHtml,
      lastEditedBy: userName,
      lastEditedAt: Date.now(),
      modified: 'just now',
      difficulty,
    };
    setOpenFile((f) => (f?.id === openFile.id ? { ...f, content: editorContent, contentHtml: htmlSnap ?? f.contentHtml } : f));
    persistFile(updated);
    if (groupId && currentUser?.uid) {
      saveDocumentContent({
        fileId: openFile.id,
        userId: currentUser.uid,
        groupId,
        html: htmlSnap || '',
        text: editorContent,
      }).catch(() => {});
      tracking.track('metric', { groupId, edits: 1 }).catch(() => {});
    }
  };

  const closeEditor = () => {
    setFocusMode(false);
    if (!readOnly) {
      onBlurSave();
      saveOpenFileNow().catch(() => {});
    }
    setOpenFile(null);
    setIsMinimized(false);
    setIsMaximized(false);
    onEditorClose?.();
  };

  const confirmDeleteAction = () => {
    if (readOnly) return;
    if (!confirmDelete) return;
    if (confirmDelete.type === 'file') {
      setFolders((prev) =>
        prev.map((f) =>
          f.id === confirmDelete.folderId ? { ...f, files: f.files.filter((x) => x.id !== confirmDelete.id) } : f
        )
      );
      if (openFile?.id === confirmDelete.id) {
        setOpenFile(null);
        setIsMinimized(false);
        setIsMaximized(false);
      }
      if (groupId) deleteWorkspaceFile(groupId, confirmDelete.id).catch(() => {});
    } else {
      if (groupId) deleteWorkspaceFolder(groupId, confirmDelete.id).catch(() => {});
      setFolders((prev) => {
        const next = prev.filter((f) => f.id !== confirmDelete.id);
        if (selectedFolderId === confirmDelete.id && next[0]) setSelectedFolderId(next[0].id);
        return next;
      });
    }
    setConfirmDelete(null);
    pushToast?.('Deleted successfully');
  };

  const btn = {
    background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)',
    color: '#fff',
    border: 'none',
    padding: '8px 14px',
    borderRadius: '8px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  };

  const panel = {
    background: darkMode ? 'rgba(28, 28, 28, 0.6)' : 'rgba(255,255,255,0.9)',
    border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`,
    borderRadius: '12px',
    padding: '16px',
  };

  const windowBtn = {
    background: 'transparent',
    border: 'none',
    fontSize: 14,
    cursor: 'pointer',
    padding: '6px 12px',
    color: '#333',
    lineHeight: 1,
  };

  const versions = openFile ? versionHistory[openFile.id] || [] : [];
  const isDoc = openFile?.type === 'document';
  // The full-screen document view: one state for the header pill, the tab dots and the strip.
  const othersHere = !isDoc
    ? []
    : collab
      ? (liveEditors[sectionsOn ? sectionList.activeId : 'default'] || []).map((e) => e.name)
      : presenceUsers.map((u) => u.displayName).filter(Boolean);
  const docState = docStatus({
    collab: collab || (liveState.status === 'refused' ? liveState : null),
    saveState,
    others: othersHere,
    readOnly: readOnly || editingLocked || !!openFile?.submitted,
    browserOnline,
  });
  const lastEdited = openFile
    ? lastEditedMeta[openFile.id]
      ? { at: lastEditedMeta[openFile.id].timestamp, by: lastEditedMeta[openFile.id].user }
      : openFile.lastEditedAt
        ? { at: Number(openFile.lastEditedAt) || Date.parse(openFile.lastEditedAt) || null, by: openFile.lastEditedBy }
        : null
    : null;
  // The whole document as it is saved and submitted: every section with its title, or the
  // single body. null while sections are still loading.
  const mergedDocument = useCallback(() => {
    if (sectionsOn) return sectionDocs.exportAll();
    return { html: editorRef.current?.getHTML?.() ?? editorHtml, tabs: [] };
  }, [sectionsOn, sectionDocs, editorHtml]);

  const downloadWord = async () => {
    setDownloading('word');
    try {
      const html = mergedDocument()?.html ?? editorHtml;
      const { downloadDocx, docxFileName } = await import('../utils/docxExport');
      await downloadDocx({ html, name: openFile?.name, pageSetup, refs });
      pushToast?.(`Downloaded “${docxFileName(openFile?.name)}”. Find it in your Downloads folder.`);
    } catch (err) {
      logger.error?.('Word download failed', err);
      pushToast?.('Could not make the Word file. Try again.');
    } finally {
      setDownloading(null);
    }
  };

  // PEER-68: PDF and Print both use the browser's print window, on the whole merged document.
  const printDocument = async (kind) => {
    setDownloading(kind);
    try {
      await printWholeDocument({
        title: openFile?.name,
        subtitle: [workspaceLabel, new Date().toLocaleDateString()].filter(Boolean).join(' · '),
        html: mergedDocument()?.html ?? editorHtml,
        pageSetup,
        refs,
      });
    } catch (err) {
      logger.error?.('Print window failed', err);
      pushToast?.('The print window could not open. Try again.');
    } finally {
      setDownloading(null);
    }
  };

  const downloadAs = (kind) => (kind === 'word' ? downloadWord() : printDocument(kind));

  // Page setup (PEER-47) follows the saved file, so a change by anyone in the group shows here.
  const storedFile = useMemo(() => [...folders.flatMap((f) => f.files || []), ...(folders.rootFiles || [])].find((f) => f.id === openFile?.id) || openFile, [folders, openFile]);
  const pageSetup = storedFile?.pageSetup || null;
  // Sources and footnotes (PEER-49), the same object while nothing in them changed.
  const refsJson = JSON.stringify([storedFile?.sources || null, storedFile?.notes || null]);
  const refs = useMemo(() => {
    const [sources, notes] = JSON.parse(refsJson);
    return normalizeRefs({ sources, notes });
  }, [refsJson]);
  const changePageSetup = async (setup) => {
    await savePageSetup(groupId, openFile.id, setup);
    setOpenFile((f) => (f ? { ...f, pageSetup: setup } : f));
  };

  const canSetPage = Boolean(groupId && !editingLocked && !openFile?.submitted);
  const apaOn = pageSetup?.style === 'apa';
  const switchApa = async () => {
    try {
      await changePageSetup(toggleApa(pageSetup));
      pushToast?.(apaOn ? 'APA style is off' : 'APA style is on for the whole document');
    } catch {
      pushToast?.('APA style could not be changed. Try again.');
    }
  };
  const coverDefaults = {
    title: openFile?.name || '',
    module: workspaceLabel,
    members: sectionMembers.map((m) => m.name).filter(Boolean).join(', '),
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  };

  // Comments between the students and earlier versions of a section (PEER-50).
  const [side, setSide] = useState(null); // 'comments' | 'versions' | null
  const [activeComment, setActiveComment] = useState(null);
  useEffect(() => {
    setSide(null);
    setActiveComment(null);
  }, [openFile?.id]);
  const studentDoc = Boolean(isDoc && isStudent && groupId);
  const { items: commentItems, actions: commentActions } = useComments({ enabled: studentDoc, groupId, fileId: openFile?.id });
  const openComments = commentItems.filter((c) => !c.parentId && !c.resolved).length;
  const shownSection = sectionsOn ? sectionList.activeId : null;
  const comments = studentDoc
    ? {
        items: commentItems,
        actions: commentActions,
        members: sectionMembers,
        uid: currentUser?.uid,
        canWrite: canSetPage,
        sectionId: shownSection,
        sections: sectionsOn ? sectionList.sections : [],
        activeId: activeComment,
        onActive: (id, sectionId) => {
          setActiveComment(id);
          setSide('comments');
          if (sectionsOn && sectionId && sectionId !== shownSection) sectionList.select(sectionId);
        },
      }
    : null;
  const versionSection = shownSection || FIRST_SECTION_ID;
  const versionStore = studentDoc
    ? {
        groupId,
        fileId: openFile.id,
        sectionId: versionSection,
        sectionTitle: sectionsOn ? activeSection?.title : '',
        save: async (kind, { html, text }, name) => {
          const snapshot = await makeSnapshot({ sectionId: versionSection, kind, name, html, text, uid: currentUser.uid, userName });
          if (snapshot) await saveSnapshot(groupId, openFile.id, snapshot);
          else if (kind === 'named') throw new Error('There is no text to save yet.');
        },
        images: (ids) => getSnapshotImages(groupId, openFile.id, ids),
      }
    : null;

  const previewAvailable = isDoc && (sectionsOn || docxExportEnabled);
  // Back to writing when another file opens, or when the preview is not offered.
  useEffect(() => {
    setDocView('write');
  }, [openFile?.id]);
  // While the preview is open it follows everyone's changes.
  useEffect(() => {
    if (docView !== 'preview' || !previewAvailable) {
      setPreviewData(null);
      return undefined;
    }
    const read = () => {
      const merged = mergedDocument();
      setPreviewData((old) => (old?.html === merged?.html && !!old === !!merged ? old : merged));
    };
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [docView, previewAvailable, mergedDocument]);

  const retrySync = () => {
    if (collab) collab.provider?.connect?.();
    else {
      setSaveState('saving');
      saveOpenFileNow()
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }
  };
  const fileTypeKey =
    openFile?.type === 'spreadsheet'
      ? 'spreadsheet'
      : openFile?.type === 'presentation'
        ? 'presentation'
        : openFile?.type === 'document'
          ? 'document'
          : 'code';
  const chrome = EDITOR_APP[fileTypeKey];

  return (
    <div style={inlineEditor ? { display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' } : undefined}>
      {/* Folders / files / insights — hidden in inline-editor mode */}
      {!inlineEditor && (<><div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: darkMode ? '#ededed' : '#1a1a1a' }}>Documents</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: darkMode ? '#9a9a9a' : '#666' }}>
            {readOnly
              ? 'View student submissions (read-only)'
              : 'Google Docs-style editor with folders and collaboration'}
          </p>
        </div>
        {!readOnly && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={btn} onClick={() => createFile('document')}>
            + Document
          </button>
          <button
            type="button"
            style={{
              ...btn,
              background: darkMode ? '#1c1c1c' : '#e8ecf1',
              color: darkMode ? '#ededed' : '#333',
              border: `1px solid ${darkMode ? '#2e2e2e' : '#ccc'}`,
            }}
            onClick={createFolder}
          >
            + Folder
          </button>
        </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr minmax(200px, 240px)', gap: 16, alignItems: 'start' }}>
        <div style={panel}>
          <h3
            style={{
              margin: '0 0 12px',
              fontSize: 11,
              fontWeight: 600,
              color: darkMode ? '#9a9a9a' : '#666',
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
            }}
          >
            Folders
          </h3>
          {folders.map((folder) => (
            <div key={folder.id} style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
              <button
                type="button"
                onClick={() => setSelectedFolderId(folder.id)}
                style={{
                  flex: 1,
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  background:
                    selectedFolderId === folder.id
                      ? 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)'
                      : 'transparent',
                  color: selectedFolderId === folder.id ? '#fff' : darkMode ? '#9a9a9a' : '#666',
                }}
              >
                {folder.name} ({readOnly ? folder.files.filter((f) => isStudentWorkspaceFile(f, userName)).length : folder.files.length})
              </button>
              {!readOnly && folders.length > 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete({ type: 'folder', id: folder.id, name: folder.name })}
                  style={{ border: 'none', background: 'transparent', color: '#e74c3c', cursor: 'pointer' }}
                >
                  Ã—
                </button>
              )}
            </div>
          ))}
        </div>

        <div style={panel}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 600, color: darkMode ? '#ededed' : '#222' }}>
            {selectedFolder?.name}
          </h3>
          {files.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 12px', color: darkMode ? '#9a9a9a' : '#999' }}>
              <p style={{ margin: 0 }}>
                {readOnly ? 'No student files in this folder yet' : 'Create a document to start writing'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {files.map((file) => {
                const meta = lastEditedMeta[file.id] || (file.lastEditedBy ? { user: file.lastEditedBy } : null);
                return (
                  <div key={file.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => openFileHandler(file)}
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 8,
                        cursor: 'pointer',
                        border: `1px solid ${openFile?.id === file.id ? '#1D9E75' : darkMode ? '#2e2e2e' : '#e8e8e8'}`,
                        background:
                          openFile?.id === file.id
                            ? darkMode
                              ? 'rgba(29,158,117,0.2)'
                              : 'rgba(29,158,117,0.08)'
                            : darkMode
                              ? 'rgba(18, 18, 18,0.4)'
                              : '#fafafa',
                        color: darkMode ? '#ededed' : '#222',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ fontSize: 11, fontWeight: 600, color: darkMode ? '#9a9a9a' : '#666', minWidth: 32 }}>
                        {file.type === 'document' ? 'DOC' : file.type === 'spreadsheet' ? 'XLS' : file.type === 'presentation' ? 'PPT' : 'CODE'}
                      </span>
                      <span>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{file.name}</div>
                        {(file.createdBy || meta) && (
                          <div style={{ fontSize: 10, color: '#1D9E75', marginTop: 2 }}>
                            {readOnly && file.createdBy
                              ? `Submitted by: ${file.createdBy}`
                              : meta
                                ? `Last edited: ${meta.user}`
                                : null}
                          </div>
                        )}
                      </span>
                    </button>
                    {!readOnly && (
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => setFileMenuId(fileMenuId === file.id ? null : file.id)}
                          style={{
                            width: 28, height: 28, borderRadius: 4,
                            border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                            background: 'transparent', color: darkMode ? '#9a9a9a' : '#666',
                            fontSize: 16, cursor: 'pointer', lineHeight: 1,
                          }}
                          aria-label="File options"
                        >
                          ⋮
                        </button>
                        {fileMenuId === file.id && (
                          <div style={{
                            position: 'absolute', right: 0, top: 30, zIndex: 50,
                            background: darkMode ? '#1c1c1c' : '#fff',
                            border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                            borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.15)', minWidth: 120,
                          }}>
                            {canChangeFile(file) && (
                              <MenuItem label="Rename" onClick={() => { setRenaming({ id: file.id, value: file.name, original: file.name, where: 'list' }); setFileMenuId(null); }} darkMode={darkMode} />
                            )}
                            <MenuItem label="Duplicate" onClick={async () => {
                              // The copy is the copier's own file.
                              const copy = { ...file, id: `file-${Date.now()}`, name: `${file.name} (copy)`, submitted: false, ownerId: currentUser?.uid || null, ownerName: userName };
                              try {
                                await saveWorkspaceFile(groupId, copy);
                                pushToast?.('File duplicated');
                              } catch { pushToast?.('Duplicate failed'); }
                              setFileMenuId(null);
                            }} darkMode={darkMode} />
                            {canChangeFile(file) && (
                              <MenuItem label="Delete" danger onClick={() => {
                                setConfirmDelete({ type: 'file', id: file.id, folderId: selectedFolder?.id, name: file.name });
                                setFileMenuId(null);
                              }} darkMode={darkMode} />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={panel}>
          <h3 style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 600, color: darkMode ? '#ededed' : '#333' }}>
            Contribution Insights
          </h3>
          {(groupMembers || []).map((m) => (
            <div
              key={m.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 12,
                marginBottom: 8,
                paddingBottom: 6,
                borderBottom: `1px solid ${darkMode ? '#2e2e2e' : '#eee'}`,
                color: darkMode ? '#d4d4d4' : '#444',
              }}
            >
              <span>{m.name?.split(' ')[0]}</span>
              <span style={{ color: darkMode ? '#9a9a9a' : '#666' }}>
                {m.edits} edits Â· {m.timeSpent}h
              </span>
            </div>
          ))}
        </div>
      </div>
      </>) } {/* end !inlineEditor sections */}

      {/* Minimized dock — hidden in inline mode (parent breadcrumb handles navigation) */}
      {openFile && isMinimized && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 250,
            background: '#2b579a',
            color: '#fff',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 -4px 20px rgba(0,0,0,0.2)',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            {openFile.name} â€” minimized (content preserved)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => setIsMinimized(false)}
              style={{ ...windowBtn, color: '#fff', background: 'rgba(255,255,255,0.15)', borderRadius: 4 }}
            >
              Restore
            </button>
            <button type="button" onClick={closeEditor} style={{ ...windowBtn, color: '#fff' }}>
              X
            </button>
          </div>
        </div>
      )}

      {/* Editor window — inline when inlineEditor=true, fixed modal otherwise */}
      {openFile && !isMinimized && (
        <div
          className={isDoc ? `pe-shell${darkMode ? ' pe-dark' : ''}${focusMode ? ' pe-focus-mode' : ''}` : undefined}
          role={isDoc ? 'dialog' : undefined}
          aria-label={isDoc ? openFile.name : undefined}
          style={isDoc ? undefined : inlineEditor ? {
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            background: '#525659',
          } : {
            position: 'fixed',
            inset: isMaximized ? 0 : undefined,
            top: isMaximized ? 0 : undefined,
            left: isMaximized ? 0 : undefined,
            right: isMaximized ? 0 : undefined,
            bottom: isMaximized ? 0 : undefined,
            background: isMaximized ? '#525659' : 'rgba(0,0,0,0.55)',
            zIndex: 200,
            display: 'flex',
            alignItems: isMaximized ? 'stretch' : 'center',
            justifyContent: 'center',
            padding: isMaximized ? 0 : 16,
          }}
        >
          <div
            className={isDoc ? 'pe-shell-inner' : undefined}
            style={isDoc ? undefined : inlineEditor ? {
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              background: '#f3f3f3',
              overflow: 'hidden',
            } : {
              width: '100%',
              maxWidth: isMaximized ? 'none' : 960,
              height: isMaximized ? '100%' : 'auto',
              maxHeight: isMaximized ? 'none' : '92vh',
              display: 'flex',
              flexDirection: 'column',
              background: '#f3f3f3',
              borderRadius: isMaximized ? 0 : 4,
              boxShadow: '0 8px 32px rgba(0,0,0,0.35)',
              overflow: 'hidden',
            }}
          >
            {isDoc && !readOnly && !liveWanted && currentUser?.uid && (
              <DraftRecovery key={openFile.id} storageKey={`peerlytics-doc-${openFile.id}`}
                savedHtml={editorHtml} onRecover={({ html, text }) => {
                  editorRef.current?.setContent?.(html);
                  handleEditorChange({ html, text: text || '' });
                }} />
            )}
            {/* Document header */}
            {isDoc && (
              <header className="pe-head">
                <div className="pe-head-left">
                  <div className="pe-head-titles" data-tour="doc-title">
                    {renaming?.where === 'head' ? (
                      <form className="pe-head-rename" onSubmit={(e) => { e.preventDefault(); renameFile(); }}>
                        <input
                          aria-label="Document name"
                          autoFocus
                          maxLength={MAX_NAME}
                          value={renaming.value}
                          onChange={(e) => setRenaming((r) => ({ ...r, value: e.target.value }))}
                          onBlur={renameFile}
                          onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }}
                        />
                      </form>
                    ) : canChangeFile(openFile) ? (
                      <h1 className="pe-head-title">
                        <button type="button" className="pe-head-title-btn" title="Rename"
                          onClick={() => setRenaming({ id: openFile.id, value: openFile.name, original: openFile.name, where: 'head' })}>
                          {openFile.name}
                        </button>
                      </h1>
                    ) : (
                      <h1 className="pe-head-title" title={openFile.name}>{openFile.name}</h1>
                    )}
                    <span className="pe-head-sub">
                      {[workspaceLabel, readOnly ? 'View only' : editingLocked ? 'Locked' : openFile.submitted ? 'Submitted' : null].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                </div>
                <div className="pe-head-right">
                  <button type="button" className="pe-head-btn pe-focus-toggle" aria-pressed={focusMode} onClick={() => setFocusMode((v) => !v)}>
                    {focusMode ? 'Exit focus mode' : 'Focus mode'}
                  </button>
                  <span className={`pe-pill pe-pill-${docState.tone}`} role="status" aria-live="polite" data-tour="doc-status">
                    <span className={`pe-dot pe-dot-${docState.tone}`} aria-hidden="true" />
                    {docState.label}
                  </span>
                  {readOnly && (
                    <button
                      type="button"
                      className={`pe-head-btn${showVersionHistory ? ' is-active' : ''}`}
                      aria-pressed={showVersionHistory}
                      onClick={() => {
                        setShowVersionHistory((v) => !v);
                        setSelectedVersionId(null);
                      }}
                    >
                      Version history
                    </button>
                  )}
                  {/* PEER-69: the editor walkthrough, any time */}
                  {isDoc && !readOnly && onStartEditorTour && (
                    <button type="button" className="pe-head-btn ob-tour-btn" data-tour="doc-tour" onClick={onStartEditorTour} title="A short tour of every tool in the editor">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" /><path d="M12 17h.01" /></svg>
                      Editor tour
                    </button>
                  )}
                  {onToggleDarkMode && (
                    <button
                      type="button"
                      className="pe-head-btn pe-theme-btn"
                      onClick={onToggleDarkMode}
                      aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                      title={darkMode ? 'Light mode' : 'Dark mode'}
                    >
                      {darkMode ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
                      ) : (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
                      )}
                    </button>
                  )}
                  <button type="button" className="pe-head-btn" onClick={closeEditor}>
                    ← Close
                  </button>
                </div>
              </header>
            )}
            {/* App title bar */}
            {!isDoc && (
            <div
              style={{
                background: chrome.titleBg,
                color: chrome.titleColor,
                padding: '10px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                userSelect: 'none',
                borderBottom: `1px solid ${fileTypeKey === 'document' ? '#dadce0' : 'rgba(0,0,0,0.12)'}`,
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 500 }}>
                {openFile.name}
                <span style={{ marginLeft: 8, fontSize: 12, opacity: 0.75, fontWeight: 400 }}>
                  {chrome.label}{readOnly ? ' · View only' : ''}
                </span>
              </span>
              <div style={{ display: 'flex' }}>
                {!inlineEditor && (
                  <button type="button" title="Minimize" onClick={() => setIsMinimized(true)}
                    style={{ ...windowBtn, color: chrome.titleColor, opacity: 0.8 }}>_</button>
                )}
                {!inlineEditor && (
                  <button type="button" title={isMaximized ? 'Restore' : 'Maximize'}
                    onClick={() => setIsMaximized((v) => !v)}
                    style={{ ...windowBtn, color: chrome.titleColor, opacity: 0.8 }}>
                    {isMaximized ? 'Restore' : 'Maximize'}
                  </button>
                )}
                <button type="button" title="Close" onClick={closeEditor}
                  style={{ ...windowBtn, color: chrome.titleColor, opacity: 0.8 }}>
                  {inlineEditor ? '← Close' : 'Close'}
                </button>
              </div>
            </div>
            )}

            {/* Action bar */}
            <div
              className={isDoc ? 'pe-docbar' : undefined}
              style={isDoc ? undefined : {
                background: chrome.barBg,
                borderBottom: '1px solid #dadce0',
                padding: '8px 16px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                alignItems: 'center',
              }}
            >
              {readOnly && (
                <span style={{ fontSize: 12, color: darkMode ? '#9cc8f3' : chrome.accent, fontWeight: 600, padding: '4px 10px', background: darkMode ? '#1a2c40' : '#e8f0fe', borderRadius: 4 }}>
                  Lecturer view (read-only)
                </span>
              )}
              {previewAvailable && (
                <span className="pe-viewswitch" role="group" aria-label="Document view" data-tour="doc-preview">
                  <button type="button" aria-pressed={docView === 'write'} onClick={() => setDocView('write')}>
                    {readOnly ? 'Document' : 'Write'}
                  </button>
                  <button type="button" aria-pressed={docView === 'preview'} onClick={() => setDocView('preview')}>
                    Merge &amp; Preview
                  </button>
                </span>
              )}
              {isDoc && docxExportEnabled && docView !== 'preview' && (
                <DownloadMenu onPick={downloadAs} busy={downloading} dark={darkMode} />
              )}
              {isDoc && (
                <button
                  type="button"
                  onClick={switchApa}
                  disabled={!canSetPage}
                  aria-pressed={apaOn}
                  title="APA 7: Times New Roman 12, double spacing, indented paragraphs, 2.54 cm margins and page numbers at the top right"
                  style={{
                    padding: '4px 10px',
                    fontSize: 12,
                    border: `1px solid ${darkMode ? '#3c4a43' : '#ccc'}`,
                    borderRadius: 3,
                    background: apaOn ? '#2b579a' : darkMode ? 'transparent' : '#fff',
                    color: apaOn ? '#fff' : darkMode ? '#cfd9d4' : '#333',
                    cursor: canSetPage ? 'pointer' : 'default',
                  }}
                >
                  APA {apaOn ? 'ON' : 'OFF'}
                </button>
              )}
              {readOnly && !isDoc && (
              <button
                type="button"
                onClick={() => {
                  setShowVersionHistory((v) => !v);
                  setSelectedVersionId(null);
                }}
                style={{
                  padding: '4px 10px',
                  fontSize: 12,
                  border: '1px solid #ccc',
                  borderRadius: 3,
                  background: showVersionHistory ? '#e8f4fc' : '#fff',
                  cursor: 'pointer',
                }}
              >
                Paste & Version Review
              </button>
              )}
              {!readOnly && !canSubmit && (
                <span style={{ fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }} title="To submit, join your lecturer's assignment with its code. A paid AI check only checks a document; it does not submit it.">
                  {currentUser?.role === 'lecturer' ? 'Personal workspace' : 'Free workspace: writing only'}
                </span>
              )}
              {!readOnly && canSubmit && (
                <button
                  type="button"
                  data-tour="doc-submit"
                  disabled={handedIn || submitting}
                  title={submission?.status === 'done' ? `${submission.byName} submitted "${submission.name || 'the work'}"` : undefined}
                  onClick={() => { setSubmitType('file'); setSubmitTargetId(selectedFolder?.id ?? null); setShowSubmitModal(true); }}
                  style={{
                    padding: '4px 12px', fontSize: 12, border: 'none', borderRadius: 3,
                    background: (handedIn || submitting) ? '#9aa0a6' : 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)',
                    color: '#fff', fontWeight: 600,
                    cursor: (handedIn || submitting) ? 'not-allowed' : 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                  }}
                >
                  {submitting && <span className="pl-spinner" style={{ width: 12, height: 12 }} />}
                  {handedIn ? 'Submitted' : submitting ? 'Submitting…' : 'Submit'}
                </button>
              )}
              {studentDoc && docView !== 'preview' && ['comments', 'versions'].map((what) => (
                <button key={what} type="button" className="pe-text-btn" data-tour={`doc-${what}`} aria-pressed={side === what} onClick={() => setSide((s) => (s === what ? null : what))}>
                  {what === 'versions' ? 'Versions' : openComments ? `Comments (${openComments})` : 'Comments'}
                </button>
              ))}
              {submissionReport && (
                <button type="button" onClick={() => setShowReportModal(true)}
                  style={{ padding: '4px 10px', fontSize: 12, border: '1px solid #1D9E75', borderRadius: 3, background: darkMode ? '#1f3a2f' : '#e8f5f0', color: darkMode ? '#8fe0bf' : '#0F6E56', cursor: 'pointer' }}>
                  View Report
                </button>
              )}
              {/* Live collaborators (Google Docs style) */}
              {!readOnly && openFile && (
                <div className="pe-people" data-tour="doc-people" style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 8, flexWrap: 'wrap' }}>
                    <span className="pe-people-label" style={{ fontSize: 10, color: '#5f6368', fontWeight: 600 }}>Editing:</span>
                  <div
                    className="pe-person" title={`${userName} (you)`}
                    style={{
                      width: 26, height: 26, borderRadius: '50%', background: '#1D9E75',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 9, fontWeight: 700, color: '#fff', border: '2px solid #fff',
                      boxShadow: '0 0 0 2px #1D9E75',
                    }}
                  >
                    {(userName || 'Y').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                  </div>
                  {presenceUsers.slice(0, 4).map((u, i) => {
                    const colors = ['#4facfe', '#f093fb', '#ffc107', '#e74c3c', '#a29bfe'];
                    const bg = u.color || colors[i % colors.length];
                    const initials = (u.displayName || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
                    return (
                      <div
                        key={u.id} className="pe-person"
                        title={`${u.displayName} is editing this file`}
                        style={{
                          width: 26, height: 26, borderRadius: '50%', background: bg,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 9, fontWeight: 700, color: '#fff', border: '2px solid #fff',
                        }}
                      >
                        {initials}
                      </div>
                    );
                  })}
                  {presenceUsers.length > 4 && <span className="pe-people-extra" title={presenceUsers.slice(4).map((u) => u.displayName).join(', ')}>+{presenceUsers.length - 4}</span>}
                  {presenceUsers.length === 0 && (
                    <span style={{ fontSize: 10, color: '#9aa0a6' }}>only you</span>
                  )}
                  <details className="pe-collaborators">
                    <summary>People</summary>
                    <ul>
                      <li>{userName || 'You'} (you)</li>
                      {othersHere.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}
                    </ul>
                  </details>
                  {/* Google-Docs-style Share / add member */}
                  {canInvite && (
                  <button
                    type="button"
                    onClick={() => { setShareEmail(''); setShareRole('member'); setShowShareModal(true); }}
                    title="Invite people to this workspace"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 4,
                      padding: '5px 12px', borderRadius: 16, border: '1px solid #1D9E75',
                      background: 'rgba(29,158,117,0.08)', color: '#0F6E56',
                      fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" />
                    </svg>
                    Invite members
                  </button>
                  )}
                </div>
              )}
              {!isDoc && (
              <span style={{ marginLeft: 'auto', fontSize: 11, color: '#888' }}>
                {editorContent.length} characters
              </span>
              )}
            </div>

            {readOnly && showVersionHistory && (
              <VersionHistoryPanel
                versions={versions}
                darkMode={false}
                selectedId={selectedVersionId}
                onSelect={setSelectedVersionId}
              />
            )}
            {readOnly && showVersionHistory && pasteEvents.length > 0 && (
              <div style={{ padding: '10px 16px', background: '#fff8e8', borderBottom: '1px solid #eee', fontSize: 12 }}>
                <strong>Paste events ({pasteEvents.length}):</strong>{' '}
                {pasteEvents.filter((p) => p.changeType === 'paste-large').length} large (red),{' '}
                {pasteEvents.filter((p) => p.changeType === 'paste-small').length} small (green)
              </div>
            )}

            {pasteAlert && (
              <div style={{ padding: '8px 16px', background: '#fff3cd', color: '#856404', fontSize: 12, borderBottom: '1px solid #ffc107' }}>
                {PASTE_MSG}
              </div>
            )}

            {submitting && (
              <div style={{ padding: '12px 20px', background: '#e8f4fc', color: '#2b579a', fontSize: 13, textAlign: 'center' }}>
                Running AI + plagiarism analysisâ€¦
              </div>
            )}

            <div
              style={{
                flex: 1,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
                background: chrome.canvasBg,
              }}
            >
              {isDoc && previewAvailable && docView === 'preview' ? (
                <MergePreview
                  title={openFile.name}
                  html={previewData?.html ?? null}
                  tabs={previewData?.tabs || []}
                  sections={sectionsOn ? sectionList.sections : []}
                  words={wordCount(editorContent)}
                  uid={currentUser?.uid}
                  canExport={docxExportEnabled}
                  pageSetup={pageSetup}
                  refs={refs}
                  wordGoal={wordGoal}
                  onDownload={downloadAs}
                  downloading={downloading}
                  dark={darkMode}
                  onBack={() => setDocView('write')}
                />
              ) : isDoc ? (
                <WorkspaceEditor
                  documentLayout
                  fileActions={[
                    ...(canChangeFile(openFile) ? [{ label: 'Rename document', run: () => setRenaming({ id: openFile.id, value: openFile.name, original: openFile.name, where: 'head' }) }] : []),
                    ...(previewAvailable ? [{ label: 'Merge & Preview', run: () => setDocView('preview') }] : []),
                    { label: 'Close document', run: closeEditor },
                  ]}
                  sectionsPanel={sectionsOn && sectionList.sections.length > 0 ? (
                    <SectionTabBar
                      sections={sectionList.sections}
                      activeId={sectionList.activeId}
                      activeTone={docState.tone}
                      editors={liveEditors}
                      members={sectionMembers}
                      uid={currentUser?.uid}
                      canChange={!(editingLocked || openFile.submitted)}
                      actions={sectionList}
                      onSelect={sectionList.select}
                      onError={(m) => pushToast?.(m)}
                    />
                  ) : null}
                  tourActive={editorTourActive}
                  // A section opens again when its write access changes (useSectionDocs).
                  key={
                    collab
                      ? `live-${openFile.id}-${sectionsOn ? `${sectionList.activeId}-${activeSection?.canWrite ? 'w' : 'r'}` : 'file'}`
                      : sectionsLoading
                        ? 'loading'
                        : 'classic'
                  }
                  darkMode={darkMode}
                  pageSetup={pageSetup}
                  onPageSetup={canSetPage ? changePageSetup : null}
                  coverDefaults={coverDefaults}
                  refs={refs}
                  onSaveRef={canSetPage ? (kind, id, value) => saveRef(groupId, openFile.id, kind, id, value) : null}
                  side={side}
                  onSide={setSide}
                  comments={comments}
                  versions={versionStore}
                  collab={collab}
                  exportAll={sectionsOn && collab ? sectionDocs.exportAll : null}
                  hideFooter
                  belowToolbar={
                    <>
                      {sectionsOn && sectionList.error && (
                        <p className="pe-section-note" role="alert">
                          The sections could not be loaded ({sectionList.error}). You are seeing the last saved copy.
                        </p>
                      )}
                      <DocStatusStrip
                        status={docState}
                        others={othersHere}
                        lastEdited={lastEdited}
                        words={wordCount(editorContent)}
                        goal={wordGoal}
                        onRetry={retrySync}
                      />
                    </>
                  }
                  feedback={feedback}
                  ref={editorRef}
                  storageKey={`peerlytics-doc-${openFile.id}`}
                  initialHtml={editorHtml}
                  readOnly={editingLocked || openFile.submitted || sectionsLoading || (sectionsOn && !!collab && activeSection?.canWrite === false)}
                  placeholder={readOnly ? '' : ''}
                  onPageChange={(current, total) => setDocPage({ current, total })}
                  onChange={handleEditorChange}
                  onTypingStart={() => {
                    isTypingRef.current = true;
                    lastTypedAtRef.current = Date.now(); // mark active writing
                    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                    typingTimerRef.current = setTimeout(() => { isTypingRef.current = false; }, 2000);
                  }}
                  onTypingStop={() => {
                    isTypingRef.current = false;
                    // Count one "edit" per typing burst (a real edit unit) so the edit
                    // metric reflects actual writing — not only blur-saves, which often
                    // never fire before submit (left every student at 0 edits → same grade).
                    if (!readOnly && groupId && currentUser?.uid) {
                      tracking.track('metric', { groupId, edits: 1 }).catch(() => {});
                    }
                    // Record a TYPED version once a MEANINGFUL chunk of new text has built up
                    // (≈40+ new chars, roughly a sentence) rather than on every micro-pause —
                    // saving per-pause produced dozens of tiny near-empty "Typed" rows that
                    // cluttered the history. The edit-count metric above still tracks every
                    // burst; this just keeps the version timeline readable and substantive.
                    if (!readOnly && openFile?.id) {
                      const prevSaved = contentBeforeEditRef.current || '';
                      const added = editorContent.length - prevSaved.length;
                      if (editorContent !== prevSaved && added >= 40) {
                        saveVersion(openFile.id, `Typed (${editorContent.length} characters)`, {
                          changeType: 'edit',
                          content: editorContent,
                          previousContent: prevSaved,
                        });
                        contentBeforeEditRef.current = editorContent;
                      }
                    }
                  }}
                  onPasteLarge={({ text, delta, pastedText }) => {
                    // Use the ACTUAL pasted text length to classify, and pass the real
                    // pasted fragment so the snippet matches the document for highlighting.
                    const size = pastedText ? pastedText.length : (delta ?? text.length - editorContent.length);
                    const changeType = classifyPasteDelta(size);
                    if (!changeType) return;
                    triggerPaste(null, text, changeType, pastedText);
                  }}
                />
              ) : openFile.type === 'spreadsheet' ? (
                <SheetsEditor
                  fileId={openFile.id}
                  readOnly={editingLocked}
                  darkMode={darkMode}
                  onChange={(serialized) => {
                    onEditorChange({ target: { value: serialized } });
                  }}
                />
              ) : openFile.type === 'presentation' ? (
                <SlidesEditor
                  fileId={openFile.id}
                  readOnly={editingLocked}
                  darkMode={darkMode}
                  onChange={(serialized) => {
                    onEditorChange({ target: { value: serialized } });
                  }}
                />
              ) : (
                <div
                  style={{
                    flex: 1,
                    overflow: 'auto',
                    padding: isMaximized ? '24px 0' : '20px 0',
                    display: 'flex',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      maxWidth: 900,
                      minHeight: isMaximized ? 'calc(100vh - 200px)' : 480,
                      background: '#fff',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                      margin: '0 24px',
                      padding: 24,
                      boxSizing: 'border-box',
                    }}
                  >
                    <textarea
                      value={editorContent}
                      readOnly={editingLocked}
                      onChange={onEditorChange}
                      onBlur={onBlurSave}
                      placeholder={readOnly ? '' : ''}
                      style={{
                        width: '100%',
                        minHeight: isMaximized ? 'calc(100vh - 280px)' : 400,
                        border: 'none',
                        outline: 'none',
                        resize: 'none',
                        cursor: readOnly ? 'default' : 'text',
                        background: readOnly ? '#fafafa' : 'transparent',
                        color: '#24292e',
                        fontFamily: 'Consolas, monospace',
                        fontSize: 14,
                        lineHeight: 1.6,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Status bar — documents use WorkspaceEditor's Google Docs footer */}
            {!isDoc && (
            <div
              style={{
                background: chrome.statusBg,
                color: chrome.statusColor,
                fontSize: 11,
                padding: '6px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                borderTop: '1px solid rgba(0,0,0,0.08)',
              }}
            >
              <span>{fileTypeKey === 'spreadsheet' ? 'Sheet1' : fileTypeKey === 'presentation' ? 'Slide view' : 'Editor'}</span>
              <span>{readOnly ? 'View only' : userName}</span>
            </div>
            )}
          </div>
        </div>
      )}


      {showReportModal && submissionReport && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ maxWidth: 720, width: '100%', maxHeight: '90vh', overflow: 'auto' }}>
            <div className="pe-submission-receipt" role="status">
              <strong>Submission recorded</strong>
              <span>Your lecturer can review this submission.{submissionReport.id ? ` Receipt: ${submissionReport.id}` : ''}</span>
            </div>
            <ReportCard report={submissionReport} documentHtml={submittedHtml} suggestedGradeOverride={myReportGrade(submissionReport)} gradeHidden={gradesHidden} darkMode={darkMode} />
            <button type="button" onClick={() => setShowReportModal(false)} style={{ marginTop: 12, width: '100%', padding: 10, borderRadius: 8, border: 'none', background: '#1D9E75', color: '#fff', cursor: 'pointer' }}>Close</button>
          </div>
        </div>
      )}

      {/* ── Share / Add member modal (Google-Docs style) ── */}
      {showShareModal && (
        <Dialog title="Invite members" darkMode={darkMode} onClose={() => setShowShareModal(false)}>
            <div className="pe-invite-members">
              <strong>Workspace members</strong>
              <span>{(groupMembers || []).map((m) => m.name || m.email).filter(Boolean).join(', ') || 'No member names available yet.'}</span>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: darkMode ? '#9a9a9a' : '#666' }}>
              Invite someone to collaborate in this workspace. They’ll get a notification to join.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="email" value={shareEmail} autoFocus
                onChange={(e) => setShareEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !sharing && shareEmail.trim()) { e.preventDefault(); handleShareInvite(); } }}
                placeholder="name@university.edu"
                style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fafafa', color: darkMode ? '#ededed' : '#111', fontSize: 13, boxSizing: 'border-box' }}
              />
              <select value={shareRole} onChange={(e) => setShareRole(e.target.value)}
                style={{ padding: '10px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fafafa', color: darkMode ? '#ededed' : '#111', fontSize: 13 }}>
                <option value="member">Member</option>
                <option value="lecturer">Lecturer</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button type="button" onClick={() => setShowShareModal(false)}
                style={{ padding: '8px 16px', borderRadius: 8, background: 'transparent', color: darkMode ? '#ededed' : '#555', border: `1px solid ${darkMode ? '#2e2e2e' : '#d0d0d0'}`, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Cancel <span style={{ opacity: 0.6, fontSize: 11 }}>Esc</span>
              </button>
              <button type="button" onClick={handleShareInvite} disabled={sharing || !shareEmail.trim()}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: (sharing || !shareEmail.trim()) ? '#9aa0a6' : 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: (sharing || !shareEmail.trim()) ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {sharing && <span className="pl-spinner" style={{ width: 12, height: 12 }} />}
                {sharing ? 'Adding…' : 'Invite'} <span style={{ opacity: 0.7, fontSize: 11 }}>↵</span>
              </button>
            </div>
        </Dialog>
      )}

      {showSubmitModal && (
        <div className="pl-fade-in" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div className="pl-modal-enter" style={{ background: darkMode ? '#1c1c1c' : '#fff', border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 16, padding: 28, width: '100%', maxWidth: 460, boxShadow: '0 20px 60px rgba(0,0,0,0.4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <span style={{ fontSize: 18, fontWeight: 700, color: darkMode ? '#ededed' : '#222' }}>Submit work</span>
              <button type="button" onClick={() => setShowSubmitModal(false)} style={{ background: 'none', border: 'none', color: darkMode ? '#9a9a9a' : '#888', cursor: 'pointer', fontSize: 20 }}>×</button>
            </div>

            {/* Submission type */}
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Submission Type</div>
              <div style={{ display: 'flex', gap: 10 }}>
                {[{ value: 'file', label: 'Single file', desc: 'Submit only this file' }, { value: 'folder', label: 'Folder', desc: 'Submit entire folder' }].map(t => (
                  <button key={t.value} type="button" onClick={() => setSubmitType(t.value)}
                    style={{ flex: 1, padding: '12px 8px', borderRadius: 10, border: `2px solid ${submitType === t.value ? '#1D9E75' : (darkMode ? '#2e2e2e' : '#ddd')}`, background: submitType === t.value ? 'rgba(29,158,117,0.12)' : 'transparent', color: submitType === t.value ? '#1D9E75' : (darkMode ? '#9a9a9a' : '#555'), cursor: 'pointer', fontSize: 12, fontWeight: submitType === t.value ? 700 : 400, textAlign: 'center' }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>{t.label}</div>
                    <div style={{ fontSize: 10, opacity: 0.7 }}>{t.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Folder selector (when folder type) */}
            {submitType === 'folder' && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: darkMode ? '#9a9a9a' : '#666', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Select Folder</div>
                <select value={submitTargetId || ''} onChange={e => setSubmitTargetId(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fafafa', color: darkMode ? '#ededed' : '#111', fontSize: 13 }}>
                  <option value="">Choose a folder…</option>
                  {folders.map(f => (
                    <option key={f.id} value={f.id}>{f.name} ({(f.files || []).length} files)</option>
                  ))}
                </select>
              </div>
            )}

            {!aiAvailable && <AiOffNotice darkMode={darkMode} />}

            <p style={{ margin: '0 0 20px', fontSize: 13, lineHeight: 1.5, color: darkMode ? '#bdbdbd' : '#555' }}>
              {individual
                ? <><strong>You submit once.</strong> It goes to your lecturer, and nobody can change it after that.</>
                : <><strong>Your group submits once.</strong> Check with the others first. It goes to your lecturer, and nobody can change it after that.</>}
            </p>

            <button type="button" disabled={submitting} onClick={handIn}
              style={{ width: '100%', padding: '12px', borderRadius: 10, border: 'none', background: submitting ? '#9aa0a6' : 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: submitting ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              {submitting && <span className="pl-spinner" />}
              {submitting ? 'Submitting and checking…' : individual ? 'Submit my work' : 'Submit for the group'}
            </button>
          </div>
        </div>
      )}

      {renaming?.where === 'list' && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <form onSubmit={(e) => { e.preventDefault(); renameFile(); }} style={{ ...panel, maxWidth: 360, width: '90%' }}
            onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }}>
            <label htmlFor="file-rename" style={{ display: 'block', margin: '0 0 10px', fontWeight: 700, color: darkMode ? '#ededed' : '#222' }}>Rename file</label>
            <input id="file-rename" autoFocus maxLength={MAX_NAME} value={renaming.value}
              onChange={(e) => setRenaming((r) => ({ ...r, value: e.target.value }))}
              style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 6, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: darkMode ? '#121212' : '#fff', color: darkMode ? '#ededed' : '#222', marginBottom: 16 }} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setRenaming(null)}
                style={{ padding: '8px 16px', borderRadius: 6, border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`, background: 'transparent', cursor: 'pointer', color: darkMode ? '#ededed' : '#333' }}>
                Cancel
              </button>
              <button type="submit" style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1D9E75', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
                Rename
              </button>
            </div>
          </form>
        </div>
      )}
      {confirmDelete && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div style={{ ...panel, maxWidth: 360, width: '90%' }}>
            <h3 style={{ margin: '0 0 8px', color: darkMode ? '#ededed' : '#222' }}>Delete this item?</h3>
            <p style={{ margin: '0 0 16px', fontSize: 14, color: darkMode ? '#9a9a9a' : '#666' }}>{confirmDelete.name}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: `1px solid ${darkMode ? '#2e2e2e' : '#ddd'}`,
                  background: 'transparent',
                  cursor: 'pointer',
                  color: darkMode ? '#ededed' : '#333',
                }}
              >
                Cancel
              </button>
              <button type="button" onClick={confirmDeleteAction} style={{ ...btn, background: '#e74c3c' }}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ label, onClick, danger, darkMode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px',
        border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 12,
        color: danger ? '#e74c3c' : (darkMode ? '#ededed' : '#222'),
      }}
    >
      {label}
    </button>
  );
}

