// Where the dashboard is, kept in its address (/dashboard?tab=<tab>&course=<id>&ws=<id>&file=<id>),
// so reloading reopens the same place and the browser's (or phone's) Back button returns to the
// previous one (PEER-42; workspace and document since PEER-35). Only ids and tab names go in the
// address, never names or text.

const ID = /^[A-Za-z0-9_-]{1,200}$/;
const clean = (value) => (typeof value === 'string' && ID.test(value) ? value : null);

/** Tabs that can stand in the address. The home tab and the workspace tabs need none. */
export const ADDRESS_TABS = ['courses', 'calendar', 'storage', 'aiReport', 'progress', 'analytics', 'contribution', 'grading', 'reports'];
export const HOME_TAB = 'projects';
/** Tabs that are inside a workspace: the address names the workspace (and document) instead. */
const WORKSPACE_TABS = new Set(['drive', 'editor']);

/**
 * { tab, courseId, workspaceId, fileId } from a location.search string; anything malformed is
 * dropped. `tab` is null for the home screen, 'drive' or 'editor' for a workspace.
 */
export function locationFromSearch(search) {
  const params = new URLSearchParams(search || '');
  const workspaceId = clean(params.get('ws'));
  // A file only means something inside its workspace.
  const fileId = workspaceId ? clean(params.get('file')) : null;
  const named = params.get('tab');
  let tab = ADDRESS_TABS.includes(named) ? named : null;
  if (workspaceId) tab = fileId ? 'editor' : 'drive';
  // A module only means something on the Modules tab.
  const courseId = tab === 'courses' ? clean(params.get('course')) : null;
  return { tab, courseId, workspaceId, fileId };
}

/**
 * The search string for a place: '' for the home screen. Other parameters are kept.
 * `tab` is the dashboard's active tab; a workspace tab writes the workspace (and its document).
 */
export function searchFor({ tab = null, courseId = null, workspaceId = null, fileId = null } = {}, current = '') {
  const params = new URLSearchParams(current || '');
  for (const key of ['tab', 'course', 'ws', 'file']) params.delete(key);
  // Before PEER-42 only the workspace was passed; it still means the workspace.
  const inWorkspace = tab === null ? Boolean(clean(workspaceId)) : WORKSPACE_TABS.has(tab);
  if (inWorkspace && clean(workspaceId)) {
    params.set('ws', workspaceId);
    if (clean(fileId) && tab !== 'drive') params.set('file', fileId);
  } else if (ADDRESS_TABS.includes(tab)) {
    params.set('tab', tab);
    if (tab === 'courses' && clean(courseId)) params.set('course', courseId);
  }
  const out = params.toString();
  return out ? `?${out}` : '';
}

/** "Back to …" for a jump from one area to another; null where no button is needed. */
export function backLabel(tab, { courseId = null } = {}) {
  switch (tab) {
    case 'projects': return 'Back to Workspaces';
    case 'courses': return courseId ? 'Back to the module' : 'Back to Modules';
    case 'calendar': return 'Back to Calendar';
    case 'storage': return 'Back to Submitted Work';
    case 'aiReport': return 'Back to AI Report';
    case 'progress': return 'Back to My progress';
    case 'grading': return 'Back to Grading';
    case 'reports': return 'Back to Reports';
    default: return null;
  }
}
