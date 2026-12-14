// PEER-43: what the AI Report page says when a submission has no report on screen, instead of a
// bare "No AI report available". The server writes a report for every hand-in, even when AI
// checking is off or failed ("AI evaluation unavailable"), so a missing one means it is still
// being written, or the work was handed in before reports were kept.

/**
 * submission: the selected submission ({ reportId, submittedAt }) or null
 * now: for tests
 * Returns { title, body, waiting }.
 */
export function missingReportMessage(submission, now = Date.now()) {
  if (!submission) {
    return {
      title: 'No submission selected',
      body: 'Open Submitted Work and choose a submission to see its report.',
      waiting: false,
    };
  }
  const at = Date.parse(submission.submittedAt || '') || 0;
  const recent = at > 0 && now - at < 10 * 60_000;
  if (submission.reportId || recent) {
    return {
      title: 'The report is still being written',
      body: 'The analysis runs on the server after hand-in and usually takes under a minute. It appears here by itself; you can read the submitted file meanwhile.',
      waiting: true,
    };
  }
  return {
    title: 'This submission has no report',
    body: 'It was handed in without an analysis report, for example before reports were kept. Read the submitted file and set the grade in Grading; your grade is final either way.',
    waiting: false,
  };
}
