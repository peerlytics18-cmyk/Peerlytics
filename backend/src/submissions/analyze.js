// The analysis of one submission, for students (store.js), the deadline job and a lecturer's
// re-check. The ai_provider flag chooses the services (services/analysisProviders.js). "Plagiarism"
// is the copy-paste percentage worked out from the paste events.
import { runAnalysis } from '../../services/analysisProviders.js';
import { buildSubmissionReport } from '../../services/reportGenerator.js';
import { reportTabs } from '../tabs/reportTabs.js';
import { containsDzongkha } from './language.js';

export const MIN_LENGTH = 10;

const stripHtml = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * @param {object} body
 * @param {{ useAi?: boolean, reason?: string, detection?: boolean }} options useAi false: no paid
 *   service is called, the report only has the paste and version facts. reason says why
 *   (billing/meter.js). detection false: only the writing analysis runs (PEER-74, pool low).
 * @returns {Promise<{ report: object, usage: object }>} usage: what the paid services billed
 * Throws an error with status 400 for content under 10 characters.
 */
export async function analyzeSubmission(
  { text, html = '', userId, fileId, groupId, fileName, versions = [], pasteEvents = [], difficulty = 1, studentName, tabs },
  { useAi = true, reason, detection = true } = {}
) {
  const plainText = (text || '').trim() || stripHtml(html || '');
  if (plainText.length < MIN_LENGTH) {
    throw Object.assign(new Error(`Content too short for analysis (min ${MIN_LENGTH} characters).`), { status: 400 });
  }

  // One service failing never blocks the submission.
  const dzongkha = containsDzongkha(plainText);
  const { usage = { pangramWords: 0, openaiInputTokens: 0, openaiOutputTokens: 0 }, ...ai } = useAi && !dzongkha
    ? await runAnalysis(plainText, { detection })
    : { aiAvailable: false, reason: dzongkha ? 'DZONGKHA' : reason };

  const pastedChars = pasteEvents.reduce((sum, p) => sum + String(p.contentSnippet || '').length, 0);
  const pastePct = Math.min(100, Math.round((pastedChars / plainText.length) * 100));

  const report = buildSubmissionReport({
    text: plainText,
    ai,
    plagiarism: { plagiarismScore: pastePct, flaggedSegments: [], source: 'paste' },
    meta: {
      userId,
      fileId,
      groupId,
      fileName,
      studentName,
      htmlLength: (html || '').length,
      difficulty,
      versionCount: versions.length,
      pasteEventCount: pasteEvents.length,
      largePasteCount: pasteEvents.filter((p) => p.changeType === 'paste-large').length,
      versions: versions.slice(0, 15),
      pasteEvents: pasteEvents.slice(0, 20),
    },
  });

  // Document tab titles (step 2.3) stay on the report.
  const keptTabs = reportTabs(tabs);
  if (keptTabs) report.tabs = keptTabs;
  return { report, usage };
}
