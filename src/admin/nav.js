// Sidebar and home screen for each admin role.
// Pure data so it runs under node --test.

export const ADMIN_NAV = {
  collegeAdmin: [
    { id: 'ca-overview', label: 'Overview', icon: 'grid' },
    { id: 'ca-lecturers', label: 'Lecturers', icon: 'users' },
    { id: 'ca-students', label: 'Students', icon: 'users', pilotOnly: true }, // PEER-52
    { id: 'ca-classes', label: 'Classes', icon: 'building' },
    { id: 'ca-courses', label: 'Modules', icon: 'book' },
    { id: 'ca-plan', label: 'Subscription', icon: 'card' },
    { id: 'ca-usage', label: 'Usage', icon: 'chart' },
    { id: 'ca-activity', label: 'Activity log', icon: 'list' },
  ],
  superAdmin: [
    { id: 'sa-home', label: 'Overview', icon: 'grid' },
    { section: 'Billing' },
    { id: 'sa-invoices', label: 'Invoices', icon: 'inbox', badge: 'unpaid' },
    { id: 'sa-subs', label: 'Subscriptions', icon: 'card' },
    { id: 'sa-plans', label: 'Plans', icon: 'tag' },
    { id: 'sa-costs', label: 'AI costs', icon: 'chart' }, // PEER-74
    { id: 'sa-payment', label: 'Payment settings', icon: 'bank' },
    { section: 'Platform' },
    { id: 'sa-colleges', label: 'Institutions', icon: 'building', badge: 'requests' },
    { id: 'sa-pilots', label: 'Pilot testing', icon: 'flask' }, // PEER-52
    { id: 'sa-users', label: 'Users', icon: 'users' },
    { id: 'sa-reports', label: 'Reports', icon: 'chart' },
    { id: 'sa-feedback', label: 'Feedback', icon: 'inbox' }, // PEER-54
    { id: 'sa-audit', label: 'Audit log', icon: 'list' },
    { id: 'sa-grading', label: 'Grading oversight', icon: 'shield' },
  ],
};

export const ADMIN_HOME = { collegeAdmin: 'ca-overview', superAdmin: 'sa-home' };

// Screens reached from another screen rather than the sidebar, and the item they highlight.
// PEER-73: old links to Verify payments open Invoices.
export const ADMIN_PARENT = {};
const RENAMED = { 'sa-queue': 'sa-invoices', 'ca-renew': 'ca-plan' };

/** The screen to show: the requested one if this role has it, else the role's home. */
export function resolveAdminView(role, asked) {
  const items = ADMIN_NAV[role] || [];
  const view = RENAMED[asked] || asked;
  if (items.some((i) => i.id === view)) return view;
  if (ADMIN_PARENT[view] && items.some((i) => i.id === ADMIN_PARENT[view])) return view;
  return ADMIN_HOME[role] ?? null;
}

/** The sidebar item to highlight for a screen. */
export const activeNavId = (view) => ADMIN_PARENT[view] || view;
