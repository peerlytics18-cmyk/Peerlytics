// What the admin screens compute from Firestore data and forms. Pure, for node --test.
// PEER-73: plans, subscriptions, invoices and pilots are in billingLogic.js.
import { normalizeDomain, toMillis } from '../utils/billing.js';

// ── forms ────────────────────────────────────────────────────────────────────────────────

export function collegeFormErrors(f) {
  const e = {};
  if (String(f.name || '').trim().length < 2) e.name = 'Enter the name.';
  // Optional: many schools have no domain of their own.
  if (String(f.emailDomain || '').trim() && !normalizeDomain(f.emailDomain)) e.emailDomain = 'Use a domain such as college.edu.bt, or leave it empty.';
  return e;
}

export const reasonError = (reason) => (String(reason || '').trim().length < 3 ? 'Give a reason (at least 3 characters).' : '');

/** Roles that belong to a college: the backend refuses them without one (PEER-35). */
export const ROLES_WITH_COLLEGE = new Set(['lecturer', 'collegeAdmin']);

/** Errors for the super admin's role change: a real change, a college where the role needs one, a reason. */
export function roleChangeErrors({ row, role, collegeId, reason }) {
  const e = {};
  const needsCollege = ROLES_WITH_COLLEGE.has(role);
  if (role === row.role && (!needsCollege || collegeId === (row.collegeId || ''))) e.role = 'Choose a different role or college.';
  if (needsCollege && !collegeId) e.collegeId = 'Choose the college.';
  const r = reasonError(reason);
  if (r) e.reason = r;
  return e;
}

/** Error for a new account name, or '' when it can be saved. */
export function accountNameError(name, current) {
  const value = String(name || '').trim();
  if (!value) return 'Enter a name.';
  if (value.length > 100) return 'Use 100 characters or fewer.';
  if (value === current) return 'Enter a different name.';
  return '';
}

/** Errors for deleting an account: a reason, and the person's email typed back exactly (any case). */
/**
 * PEER-41: the lecturers who can take over a leaving lecturer's classes and modules: active
 * lecturers of the same college, not the leaving one, by name.
 */
export function successorOptions(people, { uid, collegeId }) {
  return (people || [])
    .filter((p) => p.uid !== uid && (p.role === undefined || p.role === 'lecturer') && !p.suspended && (collegeId === undefined || p.collegeId === collegeId))
    .map((p) => ({ uid: p.uid, name: p.name || p.email || 'Lecturer', email: p.email || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** PEER-41: a hand-over is chosen when it is required. */
export const successorError = (required, successorId) => (required && !successorId ? 'Choose who takes over their classes and modules.' : '');

export function deleteAccountErrors({ reason, confirm, email }) {
  const e = {};
  const r = reasonError(reason);
  if (r) e.reason = r;
  const typed = String(confirm || '').trim().toLowerCase();
  if (!email || typed !== String(email).toLowerCase()) e.confirm = 'Type their email address exactly.';
  return e;
}

// ── users ────────────────────────────────────────────────────────────────────────────────

/** Who a user is on the Users screen: name and college name. */
/**
 * Users for the super admin's table. `filters` (PEER-36): role ('all', a role, or 'none' for not
 * chosen yet), collegeId ('all', an id, or 'none') and status ('all', 'active', 'suspended').
 */
export function userRows(users = [], colleges = [], search = '', filters = {}) {
  const { role = 'all', collegeId = 'all', status = 'all' } = filters;
  const names = new Map(colleges.map((c) => [c.id, c.name]));
  const q = search.trim().toLowerCase();
  return users
    .map((u) => ({
      uid: u.uid || u.id,
      name: u.name || u.email || 'Unnamed',
      email: u.email || '',
      role: u.role === 'admin' ? 'superAdmin' : u.role || null,
      collegeId: u.collegeId || null,
      college: u.collegeId ? names.get(u.collegeId) || 'Unknown college' : '—',
      suspended: Boolean(u.suspended),
    }))
    .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    .filter((u) => role === 'all' || (role === 'none' ? !u.role : u.role === role))
    .filter((u) => collegeId === 'all' || (collegeId === 'none' ? !u.collegeId : u.collegeId === collegeId))
    .filter((u) => status === 'all' || (status === 'suspended') === u.suspended)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const USER_ROLE_LABEL = { student: 'Student', lecturer: 'Lecturer', collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };

export const USER_CSV_COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'college', label: 'Institution' },
  { key: 'status', label: 'Status' },
];

export const userCsvRows = (rows = []) =>
  rows.map((u) => ({
    name: u.name,
    email: u.email,
    role: u.role ? USER_ROLE_LABEL[u.role] || u.role : 'Not chosen',
    college: u.college === '—' ? '' : u.college,
    status: u.suspended ? 'Suspended' : 'Active',
  }));

// ── audit log (PEER-36) ──────────────────────────────────────────────────────────────────

/** The distinct actions and people in the loaded entries, sorted, for the filter menus. */
export function auditChoices(entries = []) {
  const actions = new Set();
  const people = new Set();
  for (const e of entries) {
    if (e.action) actions.add(e.action);
    people.add(e.actorName || e.actorUid || 'system');
  }
  const sort = (set) => [...set].sort((a, b) => a.localeCompare(b));
  return { actions: sort(actions), people: sort(people) };
}

/** Entries matching the search, action and person filters (the date range is applied by the query). */
export function auditRows(entries = [], { search = '', action = 'all', person = 'all' } = {}) {
  const q = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (action === 'all' || e.action === action) &&
      (person === 'all' || (e.actorName || e.actorUid || 'system') === person) &&
      (!q || [e.action, e.actorName, e.target, e.reason].some((v) => String(v || '').toLowerCase().includes(q)))
  );
}

/** Start and end (exclusive) in ms for "YYYY-MM-DD" day inputs, in UTC; null when empty or invalid. */
export function dayRange(from, to) {
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? Date.parse(`${v}T00:00:00Z`) : null);
  const start = day(from);
  const endDay = day(to);
  const end = endDay == null ? null : endDay + 86_400_000;
  if (start != null && end != null && start >= end) return { start: null, end: null, error: 'The start date is after the end date.' };
  return { start, end, error: '' };
}

export const AUDIT_CSV_COLUMNS = [
  { key: 'at', label: 'When (UTC)' },
  { key: 'action', label: 'Action' },
  { key: 'target', label: 'About' },
  { key: 'actor', label: 'By' },
  { key: 'reason', label: 'Reason' },
];

export const auditCsvRows = (entries = []) =>
  entries.map((e) => {
    const at = toMillis(e.at);
    return {
      at: at == null ? '' : new Date(at).toISOString().replace('T', ' ').slice(0, 16),
      action: e.action || '',
      target: e.target || '',
      actor: e.actorName || e.actorUid || 'system',
      reason: e.reason || '',
    };
  });
