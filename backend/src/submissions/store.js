// Handing work in, decided here and not in the browser:
//   - only a student member, before the deadline, in a workspace made under a plan (`collegeId`).
//     A document's paid check (billing/singleChecks.js) never hands anything in;
//   - a workspace hands in once: one file, or one folder with several;
//   - the paid analysis runs only while the college's plan does, and only as often as it allows.
//     Without it the work still goes through and the lecturer grades by hand.
// A lecturer can have a submission checked again once, for example after the AI was unavailable.
import { toMillis } from '../../../src/utils/billing.js';
import { claimPaidCheck, paidCheckOf, settlePaidCheck } from '../billing/singleChecks.js';
import { getFlag } from '../flags/index.js';
import { analyzeSubmission } from './analyze.js';
import { hideGradesOnHandIn } from '../grades/store.js';
import { aiReportOf, aiUsed, analyseCounted, fullyChecked, readItem, storedReport, submitItem } from './write.js';

// Longer than any analysis takes: after this a run is treated as crashed and can start again.
export const LEASE_MS = 5 * 60_000;

export class SubmissionError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code) => {
  throw new SubmissionError(status, code);
};

export const isRunning = (job, nowMs) => job?.status === 'running' && nowMs - job.startedAtMs < LEASE_MS;
export const isDone = (job) => job?.status === 'done';

// Why a lecturer's re-check can't run (billing/usage.js) -> the answer they get.
const NO_CHECKS = { AI_OFF: 503, NO_PLAN: 403, PLAN_ENDED: 403, AI_LIMIT: 409, STUDENT_LIMIT: 409 };

/** The stored file, or the folder with its files. */
async function findItem(groupRef, { type, id }) {
  if (type === 'file') {
    const snap = await groupRef.collection('files').doc(id).get();
    if (!snap.exists) fail(404, 'ITEM_NOT_FOUND');
    return { id, type, name: snap.get('name') || 'Document', files: [{ ...snap.data(), id }] };
  }
  const [folder, files] = await Promise.all([
    groupRef.collection('folders').doc(id).get(),
    groupRef.collection('files').where('folderId', '==', id).get(),
  ]);
  if (!folder.exists) fail(404, 'ITEM_NOT_FOUND');
  if (!files.docs.length) fail(400, 'NOTHING_TO_SUBMIT');
  return { id, type, name: folder.get('name') || 'Folder', files: files.docs.map((d) => ({ ...d.data(), id: d.id })) };
}

/** @param {FirebaseFirestore.Firestore} db */
/** `source`: the live documents (collab/liveSource.js); by default this process's collab server or collabDocs. */
export function createSubmissionStore(db, { now = Date.now, analyze = analyzeSubmission, log = console.warn, source } = {}) {
  const groupOf = (id) => db.collection('groups').doc(id);

  return {
    /** @returns {Promise<{ report: object }>} */
    // The text and its sections come from the live documents (write.js); none of it from the browser.
    async submit(user, groupId, { type, id }) {
      const groupRef = groupOf(groupId);
      const startedAtMs = now();
      const claim = { status: 'running', startedAtMs, by: user.uid, byName: user.name, itemId: id };
      // Claimed in a transaction, so two members pressing Submit together hand in once.
      const group = await db.runTransaction(async (tx) => {
        const snap = await tx.get(groupRef);
        if (!snap.exists || !(snap.get('memberIds') || []).includes(user.uid)) fail(404, 'GROUP_NOT_FOUND');
        const g = snap.data();
        if (!g.collegeId) fail(403, 'FREE_WORKSPACE');
        if (isDone(g.submission)) fail(409, 'ALREADY_SUBMITTED');
        if (g.locked === true || (g.deadlineAt && toMillis(g.deadlineAt) <= startedAtMs)) fail(409, 'SUBMIT_TOO_LATE');
        if (isRunning(g.submission, startedAtMs)) fail(409, 'SUBMIT_RUNNING');
        tx.update(groupRef, { submission: claim });
        return g;
      });

      try {
        const item = await findItem(groupRef, { type, id });
        const result = await submitItem({ db, source, groupId, group, item, by: user, analyze, log, nowMs: startedAtMs });
        if (result.skipped) fail(400, 'NOTHING_TO_SUBMIT');
        await db.runTransaction(async (tx) => {
          const g = (await tx.get(groupRef)).data();
          tx.update(groupRef, {
            submission: {
              status: 'done', auto: false, at: new Date(startedAtMs).toISOString(), by: user.uid, byName: user.name,
              type, itemId: id, name: item.name, reportId: result.reportId,
            },
            // Lecturers can read the workspace from now on.
            submittedToLecturers: [...new Set([...(g.submittedToLecturers || []), ...(g.lecturerIds || [])])],
            // PEER-59: grades stay hidden from students until the lecturer releases them.
            ...hideGradesOnHandIn(g),
          });
        });
        return { report: result.report };
      } catch (err) {
        await groupRef.update({ submission: null }).catch(() => {});
        throw err;
      }
    },

    /**
     * Use one document's paid check: its writing and AI likelihood, nothing else. It is never handed
     * in, nothing is locked and no lecturer sees it. Unless both answer, the check can be used again.
     */
    async checkOnly(user, groupId, { fileId: id }) {
      if (!(await getFlag('ai_checks_available'))) fail(503, 'AI_OFF');
      const groupRef = groupOf(groupId);
      const nowMs = now();
      const snap = await groupRef.get();
      const group = snap.exists ? snap.data() : null;
      if (!group || !(group.memberIds || []).includes(user.uid)) fail(404, 'GROUP_NOT_FOUND');
      const item = await findItem(groupRef, { type: 'file', id });
      const content = await readItem(db, groupRef, item, { source, log });
      if (!content.written) fail(400, 'NOTHING_TO_SUBMIT');
      if (!(await claimPaidCheck({ db, groupId, fileId: id, now: nowMs }))) fail(409, 'NO_PAID_CHECK');

      let used = false;
      try {
        const { report } = await analyze(
          { text: content.text, html: content.html, userId: user.uid, fileId: id, groupId, fileName: item.name, studentName: user.name, versions: content.versions, pasteEvents: content.pasteEvents, tabs: content.tabs },
          { useAi: true }
        );
        if (!fullyChecked(report)) fail(503, 'ANALYSIS_UNAVAILABLE');
        const stored = { ...storedReport(report), fileId: id, fileName: item.name, checkedBy: user.uid, checkedByName: user.name, checkedAt: new Date(nowMs).toISOString() };
        await groupRef.collection('aiChecks').doc(paidCheckOf(group, id).paymentId).set(stored);
        used = true;
        return { report: stored };
      } finally {
        await settlePaidCheck({ db, groupId, fileId: id, used, now: nowMs });
      }
    },

    /** Analyse a handed-in report again, from its frozen copy. Once per workspace. */
    async recheck(user, groupId, reportId) {
      const groupRef = groupOf(groupId);
      const startedAtMs = now();
      const group = await db.runTransaction(async (tx) => {
        const snap = await tx.get(groupRef);
        if (!snap.exists || !(snap.get('lecturerIds') || []).includes(user.uid)) fail(404, 'GROUP_NOT_FOUND');
        const g = snap.data();
        if (!(g.submittedToLecturers || []).includes(user.uid)) fail(409, 'NOT_SUBMITTED');
        if (isDone(g.recheck)) fail(409, 'ALREADY_RECHECKED');
        if (isRunning(g.recheck, startedAtMs)) fail(409, 'SUBMIT_RUNNING');
        tx.update(groupRef, { recheck: { status: 'running', startedAtMs, by: user.uid } });
        return g;
      });

      try {
        const snap = await db.collection('reports').doc(reportId).get();
        if (!snap.exists || snap.get('groupId') !== groupId) fail(404, 'REPORT_NOT_FOUND');
        const old = snap.data();
        const input = {
          ...old.documentContent,
          userId: old.userId,
          studentName: old.studentName,
          fileId: old.fileId,
          fileName: old.meta?.fileName,
          groupId,
          difficulty: old.meta?.difficulty,
          versions: old.versionHistory || [],
          pasteEvents: old.pasteEvents || [],
          tabs: old.tabs,
        };
        const { report, reason } = await analyseCounted({ db, group, input, analyze, nowMs: startedAtMs, log });
        if (NO_CHECKS[reason]) fail(NO_CHECKS[reason], reason);
        // Nothing came back, so the one re-check isn't used up.
        if (!aiUsed(report)) fail(503, 'ANALYSIS_UNAVAILABLE');

        const aiReport = aiReportOf(report);
        const at = new Date(startedAtMs).toISOString();
        const newId = `${reportId}_recheck`;
        // Reports are never changed: the re-check is a new one, and the submissions point to it.
        const fresh = {
          ...old,
          ...storedReport(report),
          id: newId,
          aiReport,
          aiScore: aiReport.aiScore,
          plagiarismScore: aiReport.plagiarismScore,
          aiUnavailableMessage: null,
          recheckOf: reportId,
          recheckedBy: user.uid,
          updatedAt: at,
          createdAt: new Date(startedAtMs),
        };
        await db.collection('reports').doc(newId).set(fresh);
        const subs = await db.collection('submissions').where('reportId', '==', reportId).get();
        await Promise.all(subs.docs.map((d) => db.collection('submissions').doc(d.id).update({ reportId: newId, aiReport })));
        await groupRef.update({ recheck: { status: 'done', at, by: user.uid, reportId: newId } });
        return { report: fresh };
      } catch (err) {
        await groupRef.update({ recheck: null }).catch(() => {});
        throw err;
      }
    },
  };
}
