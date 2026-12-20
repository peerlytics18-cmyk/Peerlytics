// Entry point for backend/server.js: start the every-minute deadline lock on Firestore, the
// hourly reminder for students who haven't started three days before a deadline (PEER-60) and
// the Monday email to lecturers (PEER-61) and the plan-ending reminders to college admins (PEER-72).
import { getDeadlineDb } from './firestore.js';
import { startDeadlineJob } from './job.js';
import { startNudgeJob } from '../nudges/nudges.js';
import { startWeeklyDigest } from '../digest/digest.js';
import { startPlanReminders } from '../planReminders/planReminders.js';

export function startServerDeadlines() {
  const db = getDeadlineDb();
  startNudgeJob({ db });
  startWeeklyDigest({ db });
  startPlanReminders({ db }); // PEER-72
  return startDeadlineJob({ db });
}
