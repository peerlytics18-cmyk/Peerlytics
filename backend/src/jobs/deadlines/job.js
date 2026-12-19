// Server-side deadline enforcement (step 1.6). Every minute: find open workspaces past their
// deadline, submit each unsubmitted file the way the app does, then lock the group.
// A group that already handed in is only locked, and so is a free workspace: submitting, the AI
// check and grading belong to workspaces made under a plan (submissions/store.js).
//
// Each run asks Firestore only for the groups that are due (queries.js), so it costs one read
// when there is nothing to do. The query has no lower time limit: after a restart, or when a
// sleeping host wakes, the first run finds every deadline that was missed.
import { DEFAULT_TIMEZONE, effectiveDeadlineMs, isDue } from './time.js';
import { dueGroups } from './queries.js';
import { checksPerSubmission } from '../../billing/usage.js';
import { isDone, isRunning } from '../../submissions/store.js';
import { hideGradesOnHandIn } from '../../grades/store.js';
import { AUTO_SUBMITTER, reportIdOf, submitItem } from '../../submissions/write.js';

export const INTERVAL_MS = 60_000;
// A claim older than this is treated as a crashed run and taken over.
export const CLAIM_LEASE_MS = 10 * 60_000;

/**
 * Claim a due group in a transaction so two backends (or two ticks) never submit it twice.
 * Returns the group data when this run owns it, otherwise null.
 */
export async function claimGroup({ db, groupId, nowMs, timeZone }) {
  const ref = db.collection('groups').doc(groupId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const group = snap.data();
    if (!isDue(group, nowMs, timeZone)) return null;
    if (isRunning(group.submission, nowMs)) return null; // a student pressed Submit just in time
    const claim = group.autoSubmit;
    if (claim?.status === 'running' && nowMs - (claim.claimedAtMs || 0) < CLAIM_LEASE_MS) return null;
    tx.update(ref, {
      autoSubmit: { status: 'running', claimedAtMs: nowMs, attempts: (claim?.attempts || 0) + 1 },
    });
    return group;
  });
}

async function lockGroup({ db, groupId, nowMs, timeZone, submittedFileIds, skippedFileIds, reportId }) {
  const ref = db.collection('groups').doc(groupId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const group = snap.data();
    const lecturerIds = group.lecturerIds || [];
    const update = {
      locked: true,
      lockedAt: new Date(nowMs).toISOString(),
      lockedBy: 'deadline',
      lockedDeadline: new Date(effectiveDeadlineMs(group, timeZone)).toISOString(),
      autoSubmit: {
        status: 'done',
        claimedAtMs: group.autoSubmit?.claimedAtMs ?? nowMs,
        finishedAtMs: nowMs,
        attempts: group.autoSubmit?.attempts || 1,
        submittedFileIds,
        skippedFileIds,
      },
    };
    if (reportId) {
      update.submission = { status: 'done', auto: true, at: new Date(nowMs).toISOString(), by: AUTO_SUBMITTER.uid, byName: AUTO_SUBMITTER.name, reportId };
      // Lecturers can read the workspace from now on.
      update.submittedToLecturers = [...new Set([...(group.submittedToLecturers || []), ...lecturerIds])];
      Object.assign(update, hideGradesOnHandIn(group)); // PEER-59
    }
    tx.update(ref, update);
  });
}

async function recordFailure({ db, groupId, nowMs, log, err }) {
  await db
    .collection('groups')
    .doc(groupId)
    .update({ 'autoSubmit.status': 'failed', 'autoSubmit.error': String(err.message).slice(0, 300), 'autoSubmit.failedAtMs': nowMs })
    .catch(() => {});
  log(`[deadlines] ${groupId} failed, will retry: ${err.message}`);
  return { groupId, error: err.message };
}

/** Submit and lock one claimed group. Errors are recorded on the group and retried next tick. */
export async function processGroup({ db, groupId, group, analyze, nowMs, timeZone, log }) {
  const groupRef = db.collection('groups').doc(groupId);
  try {
    const handsIn = Boolean(group.collegeId) && !isDone(group.submission);
    const files = handsIn ? (await groupRef.collection('files').get()).docs : [];
    let budget = checksPerSubmission(); // many files can't cost more than one long submission
    let reportId = null;
    const submittedFileIds = [];
    const skippedFileIds = [];
    for (const fileDoc of files) {
      const file = { id: fileDoc.id, ...fileDoc.data() };
      if (file.submitted === true) {
        reportId ??= reportIdOf(AUTO_SUBMITTER, groupId, file.id); // an earlier run already did it
        continue;
      }
      const item = { id: file.id, type: 'file', name: file.name || 'Document', files: [file] };
      const result = await submitItem({ db, groupId, group, item, by: AUTO_SUBMITTER, budget, analyze, nowMs, log });
      (result.submitted ? submittedFileIds : skippedFileIds).push(file.id);
      if (!result.submitted) continue;
      reportId ??= result.reportId;
      budget -= result.checks;
    }
    await lockGroup({ db, groupId, nowMs, timeZone, submittedFileIds, skippedFileIds, reportId });
    log(`[deadlines] locked ${groupId}: submitted ${submittedFileIds.length}, skipped ${skippedFileIds.length}`);
    return { groupId, submittedFileIds, skippedFileIds };
  } catch (err) {
    return recordFailure({ db, groupId, nowMs, log, err });
  }
}

/** One pass over the groups that are due. Returns what was processed (for logs and tests). */
export async function runDeadlineSweep({ db, analyze, nowMs, timeZone = DEFAULT_TIMEZONE, log = () => {} }) {
  const results = [];
  for (const { id: groupId } of await dueGroups(db, nowMs)) {
    const group = await claimGroup({ db, groupId, nowMs, timeZone });
    if (!group) continue;
    results.push(await processGroup({ db, groupId, group, analyze, nowMs, timeZone, log }));
  }
  return results;
}

/**
 * Start the every-minute sweep. Returns null (job off) when there is no Firestore, because the
 * work to submit lives there. `now` is injectable so tests can drive it with
 * a fake clock. Ticks never overlap.
 */
export function startDeadlineJob({
  db,
  analyze,
  now = Date.now,
  intervalMs = INTERVAL_MS,
  timeZone = process.env.DEADLINE_TIMEZONE || DEFAULT_TIMEZONE,
  log = (line) => console.log(line),
} = {}) {
  if (!db) {
    log('ℹ Server deadline lock is OFF — missing FIREBASE_SERVICE_ACCOUNT. Work is not submitted at the deadline.');
    return null;
  }
  const job = { current: null };
  const tick = () => {
    if (job.current) return job.current;
    job.current = runDeadlineSweep({ db, analyze, nowMs: now(), timeZone, log })
      .catch((err) => log(`[deadlines] sweep failed: ${err.message}`))
      .finally(() => {
        job.current = null;
      });
    return job.current;
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  job.tick = tick;
  job.stop = () => clearInterval(timer);
  log(`✓ Server deadline lock ON (every ${Math.round(intervalMs / 1000)} s, time zone ${timeZone}).`);
  tick(); // catch up straight away on deadlines that passed while the server was down
  return job;
}
