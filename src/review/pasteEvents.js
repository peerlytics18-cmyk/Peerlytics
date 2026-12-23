// PEER-43: one student's paste events, as recorded at hand-in, for "Why this grade?". Only what
// was recorded: when, how much and a start of the pasted text. Where it came from is not known.

const PREVIEW = 120;

/** Recorded paste excerpts, with the writer supplied by the paste event. */
export function recordedPasteFlags(events = []) {
  return (events || []).filter((e) => e?.contentSnippet?.trim().length > 12).map((e, i) => ({
    id: `paste-${i}`, type: 'plagiarism', highlight: 'yellow', text: e.contentSnippet.trim(),
    authorName: e.userName || 'Unrecorded writer', authorId: e.userId,
    reason: e.changeType === 'paste-large' ? 'Large recorded paste' : 'Recorded paste',
  }));
}

const millis = (v) => {
  if (typeof v === 'number') return v;
  if (v?.toMillis) return v.toMillis();
  if (typeof v?.seconds === 'number') return v.seconds * 1000;
  const n = Date.parse(v || '');
  return Number.isFinite(n) ? n : 0;
};

/** -> [{ at, size, large, preview }] for `uid`, oldest first. */
export function pasteEventsFor(events = [], uid) {
  return (events || [])
    .filter((e) => e && uid && e.userId === uid)
    .map((e) => {
      const text = String(e.contentSnippet || '').replace(/\s+/g, ' ').trim();
      return {
        at: millis(e.timestamp ?? e.createdAt),
        size: String(e.contentSnippet || '').length,
        large: e.changeType === 'paste-large',
        preview: text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text,
      };
    })
    .sort((a, b) => a.at - b.at);
}
