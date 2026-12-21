import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gradeSubmission } from '../../../src/utils/behaviorGrade.js';
import { fakeFirestore } from '../jobs/deadlines/fakeFirestore.js';
import { submitItem } from './write.js';

test('a hand-in at the spending cap succeeds without a provider call or AI penalty', async () => {
  const previous = process.env.FLAG_AI_CHECKS_AVAILABLE;
  process.env.FLAG_AI_CHECKS_AVAILABLE = 'true';
  const nowMs = Date.parse('2026-12-20T10:00:00Z');
  const db = fakeFirestore({
    'aiPricing/current': { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 1, openaiOutputUsdPer1M: 2, monthlyCapUsd: 100 },
    'aiSpend/2026-12': { usd: 100 },
    'documents/f1': { text: 'A sufficiently long essay for a hand-in.', html: '<p>A sufficiently long essay for a hand-in.</p>' },
  });
  let sealed = false;
  const source = { read: async () => null, freezeFile: () => ({ seal: () => { sealed = true; }, thaw() {} }) };
  try {
    const result = await submitItem({
      db, source, nowMs, groupId: 'g1', group: { collegeId: 'c1', lecturerIds: ['l1'] },
      item: { id: 'f1', name: 'Essay', type: 'file', files: [{ id: 'f1', name: 'Essay', type: 'document' }] },
      by: { uid: 's1', name: 'Student' }, analyze: async () => { throw new Error('Provider must not be called'); },
    });
    assert.equal(result.submitted, true);
    assert.equal(sealed, true);
    assert.equal(db.store.get('submissions/sub_g1_f1').status, 'submitted');
    const report = db.store.get('reports/sub_g1_f1');
    assert.match(report.aiUnavailableMessage, /AI check skipped: monthly spending limit reached/);
    assert.match(report.feedback.summary, /lecturer grades it by hand/);
    const grade = gradeSubmission({ writing: { grammar: 8, clarity: 8, structure: 8, content: 8 }, aiProbability: (report.scores.aiUsageScore ?? 0) / 100 });
    assert.equal(grade.penalties.ai, 0);
    assert.equal(grade.baseScore, 8);
  } finally {
    if (previous === undefined) delete process.env.FLAG_AI_CHECKS_AVAILABLE;
    else process.env.FLAG_AI_CHECKS_AVAILABLE = previous;
  }
});
