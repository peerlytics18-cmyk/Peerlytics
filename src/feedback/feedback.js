// PEER-54: feedback kinds and checks shared by the button and the super admin's screen.
export const FEEDBACK_KINDS = [['problem', 'Something is wrong'], ['idea', 'An idea'], ['other', 'Something else']];
export const KIND_LABEL = { problem: 'Problem', idea: 'Idea', other: 'Other' };

/** The same limits as the server (backend/src/feedback/routes.js). */
export function feedbackError(message) {
  const n = String(message || '').trim().length;
  if (n < 5) return 'Write a few words first.';
  if (n > 2000) return 'Keep it under 2000 characters.';
  return '';
}

/** filters: { status: all|new|done, kind: all|problem|idea|other, pilot: all|pilot } */
export function filterFeedback(list = [], { status = 'new', kind = 'all', pilot = 'all' } = {}) {
  return list
    .filter((f) => status === 'all' || (f.status || 'new') === status)
    .filter((f) => kind === 'all' || f.kind === kind)
    .filter((f) => pilot === 'all' || f.pilot === true);
}

// ---- PEER-57: lecturer comments shown on the student's report ----

const millis = (t) => (typeof t?.toMillis === 'function' ? t.toMillis() : typeof t?.seconds === 'number' ? t.seconds * 1000 : 0);

/** Newest first; one still being saved (no time yet) comes first. */
export const commentsByNewest = (items = []) => [...items].sort((a, b) => (millis(b.createdAt) || Infinity) - (millis(a.createdAt) || Infinity));

/** The commented words, cut to about `max` characters at a word. */
export function shortQuote(text, max = 160) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[,.;:]$/, '')}…`;
}
