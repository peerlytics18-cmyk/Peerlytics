// AI detection with Pangram (https://docs.pangram.com/api-reference/ai-detection), a detector
// made for this job. The text is submitted as a task, then the result is polled. Returns
//   { available, aiScore (0-100), assistedScore (0-100), classification, flaggedSegments }
// or { available: false, reason }; it never throws. The result is a signal, not proof.
import axios from 'axios';
import { clampPct, compileSchema, failureReason, isMissingKey, withOneRetry } from './providerSupport.js';

const BASE_URL = 'https://text.external-api.pangram.com';
const REQUEST_TIMEOUT_MS = 15_000;
const TOTAL_TIMEOUT_MS = 60_000;
const POLL_MS = 1_000;
const MIN_WORDS = 50; // shorter texts give no detector enough to go on
const MAX_FLAGS = 40;

const isTask = compileSchema({
  type: 'object',
  required: ['task_id'],
  properties: { task_id: { type: 'string', pattern: '^[A-Za-z0-9_-]+$' } },
});
const fraction = { type: 'number', minimum: 0, maximum: 1 };
const isResult = compileSchema({
  type: 'object',
  required: ['stage', 'fraction_ai', 'fraction_ai_assisted', 'fraction_human', 'windows'],
  properties: {
    stage: { const: 'STAGE_SUCCESS' },
    version: { type: 'string' },
    fraction_ai: fraction,
    fraction_ai_assisted: fraction,
    fraction_human: fraction,
    windows: {
      type: 'array',
      items: {
        type: 'object',
        required: ['text', 'label', 'confidence'],
        properties: { text: { type: 'string' }, label: { type: 'string' }, confidence: { type: 'string' } },
      },
    },
  },
});

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Sentences, not whole windows: a window can span two authors, and the report finds who wrote a
// flagged passage by looking for it in the version history.
function flagsFrom(windows, text) {
  const haystack = squash(text);
  const seen = new Set();
  const flags = [];
  for (const w of windows) {
    if (w.label !== 'AI-Generated' || w.confidence === 'Low') continue;
    for (const raw of w.text.match(/[^.!?\n]+[.!?]*/g) || []) {
      const sentence = raw.trim();
      const key = squash(sentence);
      if (key.length < 30 || seen.has(key) || !haystack.includes(key)) continue;
      seen.add(key);
      flags.push({
        id: `ai-${flags.length}`,
        type: 'ai-generated',
        highlight: 'red',
        text: sentence,
        reason: `Possible AI writing (Pangram, ${w.confidence.toLowerCase()} confidence). A signal, not proof.`,
      });
      if (flags.length === MAX_FLAGS) return flags;
    }
  }
  return flags;
}

export async function detectAIWithPangram(text, { pollMs = POLL_MS, totalMs = TOTAL_TIMEOUT_MS, retryMs } = {}) {
  const apiKey = process.env.PANGRAM_API_KEY;
  if (isMissingKey(apiKey)) return { available: false, reason: 'no-key' };
  if (String(text || '').split(/\s+/).filter(Boolean).length < MIN_WORDS) return { available: false, reason: 'too-short' };

  const options = { headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' }, timeout: REQUEST_TIMEOUT_MS };
  const deadline = Date.now() + totalMs;
  try {
    // public_dashboard_link stays false: it would put the student's text on a public page.
    const body = { text, model: process.env.PANGRAM_MODEL || 'default', public_dashboard_link: false };
    const { data: task } = await withOneRetry(() => axios.post(`${BASE_URL}/task`, body, options), { delayMs: retryMs });
    if (!isTask(task)) return { available: false, reason: 'bad-response' };

    for (;;) {
      const { data } = await withOneRetry(() => axios.get(`${BASE_URL}/task/${task.task_id}`, options), { delayMs: retryMs });
      if (data?.stage === 'STAGE_FAILED') return { available: false, reason: 'error' };
      if (data?.stage === 'STAGE_SUCCESS') {
        if (!isResult(data)) return { available: false, reason: 'bad-response' };
        const aiScore = clampPct(data.fraction_ai * 100);
        return {
          available: true,
          aiScore,
          assistedScore: clampPct(data.fraction_ai_assisted * 100),
          classification: aiScore >= 70 ? 'AI' : aiScore >= 40 ? 'Mixed' : 'Human',
          flaggedSegments: flagsFrom(data.windows, text),
          model: `pangram-${data.version || 'default'}`,
          // PEER-74: what Pangram bills by.
          words: String(text).split(/\s+/).filter(Boolean).length,
        };
      }
      if (Date.now() + pollMs > deadline) return { available: false, reason: 'timeout' };
      await new Promise((r) => setTimeout(r, pollMs));
    }
  } catch (err) {
    const reason = failureReason(err);
    console.error('[Pangram] request failed:', err.response?.status || err.code || '', reason);
    return { available: false, reason };
  }
}
