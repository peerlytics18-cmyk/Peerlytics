// What the document (or one tab of it) is doing right now, as one state. Pure, so the header,
// the tab dots and the status strip always agree and the rules are tested.
//
// Tones, most important first, so two states are never shown at once:
//   error    red    could not save or sync, or no permission
//   pending  amber  changes not saved yet, saving, offline or reconnecting
//   editing  blue   someone else is writing here now
//   saved    green  everything is saved
// "View only" (a lecturer, a locked or submitted document) is neutral.

export const TONES = ['error', 'pending', 'editing', 'saved', 'idle'];

const REFUSED = {
  NOT_A_MEMBER: 'You are not a member of this workspace.',
  NOT_SUBMITTED: 'This work has not been handed in yet.',
  TOKEN_INVALID: 'Your sign-in expired. Reload the page.',
};

/**
 * collab: the live-editing state from useCollab (or null without live editing)
 *   { status, online, unsynced, reason }
 * saveState: classic autosave, 'saved' | 'pending' | 'saving' | 'error'
 * others: names of other people editing (this tab, or the document)
 * readOnly: nobody can type here
 * Returns { tone, label, detail, canRetry }.
 */
export function docStatus({ collab = null, saveState = 'saved', others = [], readOnly = false, browserOnline = true } = {}) {
  if (collab?.status === 'refused') {
    return { tone: 'error', label: 'No access', detail: REFUSED[collab.reason] || 'The live editing server refused this document.', canRetry: false };
  }
  if (!collab && saveState === 'error') {
    return { tone: 'error', label: 'Not saved', detail: 'The last changes could not be saved. They are still on this page.', canRetry: true };
  }
  if (readOnly) {
    return { tone: 'idle', label: 'View only', detail: '', canRetry: false };
  }
  if (collab) {
    if (collab.status === 'connecting') return { tone: 'pending', label: 'Connecting…', detail: '', canRetry: false };
    if (collab.status === 'offline' || collab.online === false || !browserOnline) {
      return { tone: 'pending', label: 'Offline', detail: 'Reconnecting. Your changes are kept on this device and merge when you are back online.', canRetry: true };
    }
    if (collab.unsynced > 0) return { tone: 'pending', label: 'Syncing…', detail: '', canRetry: false };
  } else if (saveState === 'pending' || saveState === 'saving') {
    return { tone: 'pending', label: saveState === 'saving' ? 'Saving…' : 'Unsaved changes', detail: '', canRetry: false };
  } else if (!browserOnline) {
    return { tone: 'pending', label: 'Offline', detail: 'You are offline. Changes are saved when the connection is back.', canRetry: false };
  }
  if (others.length) {
    return { tone: 'editing', label: `${formatNames(others)} ${others.length === 1 ? 'is' : 'are'} editing`, detail: '', canRetry: false };
  }
  return { tone: 'saved', label: collab ? 'All changes synced' : 'All changes saved', detail: '', canRetry: false };
}

/** "Sonam", "Sonam and Kezang", "Sonam, Kezang and 2 others". */
export function formatNames(names) {
  const list = [...new Set(names.filter(Boolean))];
  if (list.length <= 1) return list[0] || 'Someone';
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list[0]}, ${list[1]} and ${list.length - 2} other${list.length - 2 === 1 ? '' : 's'}`;
}

/** Initials for an avatar: "Sonam Dorji" -> "SD". */
export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Who else is in one section, from its live document's awareness states (excluding this
 * browser): [{ name, color }]. The editor publishes { user } only while the section is on
 * screen (WorkspaceEditor), so being connected to a section doesn't count.
 */
export function editorsIn(states, ownClientId) {
  const out = [];
  for (const [clientId, state] of states || []) {
    if (clientId === ownClientId || !state?.user) continue;
    out.push({ name: state.user.name || 'Member', color: state.user.color });
  }
  return out;
}

/** "just now", "5 min ago", "2 h ago", or a date. */
export function timeAgo(ms, now = Date.now()) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ms).toLocaleDateString();
}

/** Words in a plain text. */
export function wordCount(text) {
  const t = String(text || '').trim();
  return t ? t.split(/\s+/).length : 0;
}
