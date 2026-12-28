// Hand in one file or folder of a workspace: read the work, analyse it and write the report,
// the submissions and the lecturers' notifications. The text comes from the live documents
// (liveContent.js), frozen while it is handed in; files that never used live editing are read
// from documents/{fileId}. Nothing the browser sends is handed in. Used when a student submits (store.js) and by
// the deadline job. The browser can't write any of these (firestore.rules), so a report or a
// submission can't be forged.
// Document ids are fixed per workspace and item, so a retry after a crash overwrites instead of
// duplicating.
import { inbox, notice } from '../notifications/notice.js';
import { citeStyleOf, normalizeRefs, usedRefs } from '../../../src/utils/citations.js';
import { detectContentDifficulty } from '../../../src/utils/difficultyDetection.js';
import { reserveWords, settleWords, wordsSent } from '../billing/meter.js';
import { liveSource } from '../collab/liveSource.js';
import { analyzeSubmission, MIN_LENGTH } from './analyze.js';
import { containsDzongkha } from './language.js';
import { readLiveFile } from './liveContent.js';

export const AUTO_SUBMITTER = { uid: 'deadline', name: 'Deadline auto-submit', auto: true };
export const reportIdOf = (by, groupId, itemId) => `${by.auto ? 'auto' : 'sub'}_${groupId}_${itemId}`;
const MAX_LIST_BYTES = 250_000; // versions and pastes each, so a document stays under Firestore's 1 MB

const stripHtml = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const docsOf = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const newestFirst = (a, b) => (b.timestamp || 0) - (a.timestamp || 0);

/** The first items that fit in `max` bytes. */
function fit(list, max = MAX_LIST_BYTES) {
  const out = [];
  let size = 0;
  for (const item of list) {
    size += JSON.stringify(item).length;
    if (size > max) break;
    out.push(item);
  }
  return out;
}

/** The live text, or null. A live document that can't be read falls back to the saved copy. */
async function readLive(db, groupRef, file, source, log) {
  try {
    return await readLiveFile({ db, groupId: groupRef.id, fileId: file.id, source });
  } catch (err) {
    log(`[submissions] live text of ${groupRef.id}/${file.id} unreadable, using the saved copy: ${err.message}`);
    return null;
  }
}

async function readFile(db, groupRef, file, { source, log }) {
  const [body, versions, pastes, live] = await Promise.all([
    db.collection('documents').doc(file.id).get(),
    groupRef.collection('versions').where('fileId', '==', file.id).get(),
    groupRef.collection('pasteEvents').where('fileId', '==', file.id).get(),
    readLive(db, groupRef, file, source, log),
  ]);
  const common = { name: file.name, versions: docsOf(versions), pasteEvents: docsOf(pastes) };
  if (live) return { ...common, html: live.html, text: live.text, tabs: live.tabs, authorship: live.authorship || null };
  const stored = body.exists ? body.data() : {};
  const html = stored.html || file.contentHtml || '';
  return { ...common, html, text: stored.text || file.content || stripHtml(html), tabs: null };
}

/**
 * A file as it is, or a folder's files one after the other. `source` gives the live documents
 * (collab/liveSource.js); a file's sections come back as `tabs`.
 */
export async function readItem(db, groupRef, item, { source, log = () => {} } = {}) {
  source ??= liveSource(db);
  const parts = await Promise.all(item.files.map((f) => readFile(db, groupRef, f, { source, log })));
  const written = parts.some((p) => p.text.trim().length >= MIN_LENGTH);
  return {
    written,
    text: item.type === 'file' ? parts[0].text : parts.map((p) => `# ${p.name}\n${p.text}`).join('\n\n').trim(),
    html: item.type === 'file' ? parts[0].html : parts.map((p) => `<h3>${escapeHtml(p.name)}</h3>${p.html}`).join('<hr/>'),
    tabs: item.type === 'file' ? parts[0].tabs : null,
    // Who wrote which text (PEER-40): only for one file with live text, not for folders.
    authorship: item.type === 'file' ? parts[0].authorship || null : null,
    versions: parts.flatMap((p) => p.versions).sort(newestFirst).slice(0, 25),
    // Paste events keep each author's userId, so per-student penalties still apply.
    pasteEvents: parts.flatMap((p) => p.pasteEvents),
  };
}

const escapeHtml = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const aiReportOf = (report) => ({
  aiScore: report.scores?.aiUsageScore ?? report.scores?.aiAuthenticityScore ?? 0,
  plagiarismScore: report.scores?.plagiarismScore ?? 0,
  feedback: report.feedback || {},
});

export const aiUsed = (report) => Boolean(report?.aiDetectionAvailable || report?.writingAnalysisAvailable);

/**
 * Reserve the words in the institution's pool, analyse, and count the words each service that
 * answered was sent (PEER-73). Without words, or when the analysis breaks, the report has no AI
 * part: the work always goes through.
 * @returns {Promise<{ report: object, words: number, reason?: string }>}
 */
export async function analyseCounted({ db, group, input, analyze, budget, nowMs, log }) {
  // Dzongkha is supported for writing and paste tracking, but not for automated language
  // analysis. Skip the reservation too, so this work never consumes the institution's pool.
  if (containsDzongkha(input.text || stripHtml(input.html))) {
    const { report } = await analyze(input, { useAi: false, reason: 'DZONGKHA' });
    return { report, words: 0, reason: 'DZONGKHA' };
  }
  const { words, reservation, reason, detection = true } = await reserveWords({ db, group, groupId: input.groupId, text: input.text, budget, now: nowMs });
  let report = null;
  let usage = {};
  if (words) {
    try {
      ({ report, usage = {} } = await analyze(input, { useAi: true, detection }));
    } catch (err) {
      log(`[submissions] analysis failed for ${input.groupId}/${input.fileId}, submitting without it: ${err.message}`);
    }
  }
  report ??= (await analyzeSubmission(input, { useAi: false, reason })).report;
  const used = wordsSent(input.text) * ((report?.aiDetectionAvailable ? 1 : 0) + (report?.writingAnalysisAvailable ? 1 : 0));
  await settleWords({ db, reservation, used: words ? used : 0, group, now: nowMs, usage, fileId: input.fileId, groupId: input.groupId, detection });
  return { report, words: words ? used : 0, reason };
}

/** The report as it is stored: no undefined values, and the history only once (versionHistory). */
export function storedReport(report) {
  return JSON.parse(JSON.stringify({ ...report, meta: { ...report.meta, versions: undefined, pasteEvents: undefined } }));
}

/**
 * @param {object} input
 * @param {{ id, name, type: 'file'|'folder', files: object[] }} input.item files as stored, with ids
 * @param {{ uid, name, classSection?, auto? }} input.by
 * @param {number} [input.budget] AI-check words this hand-in may still use
 * @param {object} [input.source] the live documents (collab/liveSource.js)
 * @returns {Promise<{ submitted: true, reportId, report, words } | { skipped: 'too-short' }>}
 */
export async function submitItem({ db, source, ...input }) {
  source ??= liveSource(db);
  // No edits while the text is read and handed in: what is read is what is handed in. Edits
  // refused meanwhile come back if it is refused (thaw); once handed in it stays closed (seal).
  const holds = input.item.files.map((f) => source.freezeFile(input.groupId, f.id));
  let handedIn = false;
  try {
    const result = await handIn({ db, source, ...input });
    handedIn = Boolean(result.submitted);
    return result;
  } finally {
    for (const hold of holds) (handedIn ? hold.seal : hold.thaw)();
  }
}

/** Every file's sources and footnotes together; their ids are random, so they don't clash. */
function refsOf(files) {
  const all = files.map(normalizeRefs);
  return { sources: Object.assign({}, ...all.map((r) => r.sources)), notes: Object.assign({}, ...all.map((r) => r.notes)) };
}

async function handIn({ db, source, groupId, group, item, by, budget, analyze = analyzeSubmission, nowMs, log = () => {} }) {
  const groupRef = db.collection('groups').doc(groupId);
  const [content, analyticsSnap] = await Promise.all([
    readItem(db, groupRef, item, { source, log }),
    db.collection('analytics').doc(groupId).collection('members').get(),
  ]);
  if (!content.written) return { skipped: 'too-short' };
  const { text, html, versions, pasteEvents, tabs, authorship } = content;
  const analytics = docsOf(analyticsSnap);

  const submittedAt = new Date(nowMs).toISOString();
  const createdAt = new Date(nowMs);
  const reportId = reportIdOf(by, groupId, item.id);
  const input = {
    text,
    html,
    userId: by.uid,
    fileId: item.id,
    groupId,
    fileName: item.name,
    studentName: by.name,
    difficulty: detectContentDifficulty({ text, html, type: item.type === 'file' ? item.files[0].type : 'document' }),
    versions,
    pasteEvents,
    tabs,
  };
  const { report: result, words } = await analyseCounted({ db, group, input, analyze, budget, nowMs, log });

  const aiReport = aiReportOf(result);
  const snapshot = {
    documentContent: { html, text },
    // The sources and footnotes the text uses (PEER-49), as they were; they are not analysed.
    // The reference style the group chose (PEER-57), so the lecturer sees the same list.
    references: { ...usedRefs(html, refsOf(item.files)), style: citeStyleOf(item.files.find((f) => f?.pageSetup)?.pageSetup?.citeStyle) },
    // Who wrote which part, as it was when handed in (title, owner, editors, status, words).
    sections: tabs || null,
    // Who wrote which text, from the live editing server's records (src/collab/authorship.js).
    authorship: authorship || null,
    versionHistory: fit(versions),
    pasteEvents: fit(pasteEvents.slice(0, 30)),
    analytics,
    aiReport,
  };
  const report = {
    ...storedReport(result),
    ...snapshot,
    id: reportId,
    fileId: item.id,
    documentId: item.id,
    groupId,
    workspaceId: groupId,
    projectId: groupId,
    userId: by.uid,
    studentName: by.name,
    submittedAt,
    updatedAt: submittedAt,
    autoSubmitted: by.auto === true,
    aiScore: aiReport.aiScore,
    plagiarismScore: aiReport.plagiarismScore,
    createdAt,
  };
  await db.collection('reports').doc(reportId).set(report);

  // One submission per lecturer, each with the same frozen copy.
  const lecturerIds = group.lecturerIds || [];
  const targets = lecturerIds.length ? lecturerIds : [null];
  const isFolder = item.type === 'folder';
  for (const lecturerId of targets) {
    const id = targets.length === 1 ? reportId : `${reportId}_${lecturerId}`;
    await db.collection('submissions').doc(id).set({
      id,
      workspaceId: groupId,
      submittedBy: by.uid,
      submittedByName: by.name,
      autoSubmitted: by.auto === true,
      classSection: by.classSection || '',
      lecturerId,
      lecturerEmail: null,
      type: item.type,
      fileId: item.id,
      fileName: isFolder ? null : item.name || null,
      folderId: isFolder ? item.id : null,
      folderName: isFolder ? item.name || null : null,
      reportId,
      parentSubmissionId: targets.length > 1 ? reportId : null,
      status: 'submitted',
      submittedAt,
      createdAt,
      ...snapshot,
    });
  }

  for (const file of item.files) {
    await groupRef.collection('files').doc(file.id).set(
      { submitted: true, autoSubmitted: by.auto === true, submittedAt, updatedAt: createdAt },
      { merge: true }
    );
  }

  // PEER-65: marked anonymously, the hand-in is told without the student's name (grades are
  // hidden from here until the lecturer releases them, so the group counts as anonymous now).
  const anonymous = group?.anonymousMarking !== false && group?.gradesReleased !== true;
  const who = anonymous ? 'A group member' : by.name;
  const message = by.auto
    ? `${who} submitted "${item.name}" for review at the deadline. Report: ${reportId}`
    : `${who} submitted "${item.name}" for review. Report: ${reportId}`;
  await groupRef.collection('activity').doc(`${by.auto ? 'auto' : 'sub'}_${item.id}`).set({ user: 'System', action: message, timestamp: nowMs, createdAt });
  // PEER-38: in each lecturer's own inbox, so the bell shows it whichever workspace is open.
  // The id makes a retry write the same notification again rather than a second one.
  const handedIn = by.auto || anonymous
    ? `"${item.name}" was handed in${by.auto ? ' at the deadline' : ''} by ${group?.individual && anonymous ? 'a student' : `${group?.name || 'a group'}`}.`
    : `handed in "${item.name}" for review.`;
  for (const lecturerId of lecturerIds) {
    await inbox(db, lecturerId).doc(`${by.auto ? 'auto' : 'sub'}_${groupRef.id}_${item.id}`).set(notice({
      type: 'handin',
      message: handedIn,
      actor: by.auto || anonymous ? null : by,
      link: { view: 'submitted', groupId: groupRef.id },
    }));
  }
  return { submitted: true, reportId, report, words };
}
