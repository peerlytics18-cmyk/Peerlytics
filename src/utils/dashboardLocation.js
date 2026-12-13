// Where the dashboard is, kept in its address (/dashboard?ws=<id>&file=<id>), so reloading
// the page reopens the same workspace and document instead of going back to the home screen.
// Only ids go in the address, never names or text.

const ID = /^[A-Za-z0-9_-]{1,200}$/;
const clean = (value) => (typeof value === 'string' && ID.test(value) ? value : null);

/** { workspaceId, fileId } from a location.search string; anything malformed is dropped. */
export function locationFromSearch(search) {
  const params = new URLSearchParams(search || '');
  const workspaceId = clean(params.get('ws'));
  // A file only means something inside its workspace.
  const fileId = workspaceId ? clean(params.get('file')) : null;
  return { workspaceId, fileId };
}

/** The search string for a place: '' for the home screen. Other parameters are kept. */
export function searchFor({ workspaceId = null, fileId = null } = {}, current = '') {
  const params = new URLSearchParams(current || '');
  params.delete('ws');
  params.delete('file');
  if (clean(workspaceId)) {
    params.set('ws', workspaceId);
    if (clean(fileId)) params.set('file', fileId);
  }
  const out = params.toString();
  return out ? `?${out}` : '';
}
