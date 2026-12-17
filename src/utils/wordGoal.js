// How long the work should be (PEER-50): a range of words a lecturer sets on an assignment, for
// example 1,000 to 1,500, copied to each group as groups/{id}.wordGoal. Guidance only: it never
// blocks handing in and never changes a grade.

export const MAX_WORD_GOAL = 100_000;

const whole = (v) => (Number.isInteger(v) && v >= 1 && v <= MAX_WORD_GOAL ? v : null);

/** A safe { min, max }, or null. */
export function cleanWordGoal(goal) {
  const min = whole(goal?.min);
  const max = whole(goal?.max);
  return min && max && min < max ? { min, max } : null;
}

/** The two boxes of the form, as text -> { goal } (null when both are empty) or { error }. */
export function readWordGoal(minText, maxText) {
  const [a, b] = [minText, maxText].map((v) => String(v ?? '').replace(/[\s,]/g, ''));
  if (!a && !b) return { goal: null };
  if (![a, b].every((v) => /^\d{1,6}$/.test(v))) return { error: 'wordGoalInvalid' };
  const goal = cleanWordGoal({ min: Number(a), max: Number(b) });
  return goal ? { goal } : { error: 'wordGoalInvalid' };
}

export const goalText = (goal) => `${goal.min.toLocaleString('en')} to ${goal.max.toLocaleString('en')}`;

/** Where `words` is against the goal: { state: 'under' | 'in' | 'over', label, share (0..1 of the fewest) }. */
export function goalProgress(words, goal) {
  const g = cleanWordGoal(goal);
  if (!g) return null;
  const of = `${words.toLocaleString('en')} of ${goalText(g)} words`;
  if (words < g.min) return { state: 'under', share: words / g.min, label: of, hint: `${(g.min - words).toLocaleString('en')} to go` };
  if (words > g.max) return { state: 'over', share: 1, label: of, hint: `${(words - g.max).toLocaleString('en')} over` };
  return { state: 'in', share: 1, label: of, hint: 'in range' };
}
