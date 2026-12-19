// Entry point for backend/server.js: start the every-minute deadline lock on Firestore, the
// hourly reminder for students who haven't started three days before a deadline (PEER-60) and
// the Monday email to lecturers (PEER-61).
import { getDeadlineDb } from './firestore.js';
import { startDeadlineJob } from './job.js';
import { startNudgeJob } from '../nudges/nudges.js';
import { startWeeklyDigest } from '../digest/digest.js';

export function startServerDeadlines() {
  const db = getDeadlineDb();
  startNudgeJob({ db });
  startWeeklyDigest({ db });
  return startDeadlineJob({ db });
}
