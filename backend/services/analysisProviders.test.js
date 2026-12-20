// Pangram, OpenAI and LanguageTool through the axios adapter: no test leaves the machine.
import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import axios from 'axios';
import { detectAIWithPangram } from './pangramService.js';
import { reviewWritingWithOpenAI } from './openaiWritingService.js';
import { checkGrammarWithLanguageTool, splitText } from './languageToolService.js';
import { limitWords } from './providerSupport.js';
import { analyzeSubmission } from '../src/submissions/analyze.js';

const FLAGGED = 'The river valleys of Bhutan shape how farmers plan every season.';
const TEXT = `${FLAGGED} ${'We visited the farms near Punakha and asked people about water, seeds and roads. '.repeat(6)}`.trim();
const NAMES = ['FLAG_AI_PROVIDER', 'FLAG_AI_DETECTION_ENABLED', 'PANGRAM_API_KEY', 'PANGRAM_MODEL', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'LANGUAGETOOL_URL', 'LANGUAGETOOL_LANGUAGE', 'ANALYSIS_MAX_WORDS'];
const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
const realAdapter = axios.defaults.adapter;
const realError = console.error;

let calls;
let logged;
let answers;

const pangramResult = (over = {}) => ({
  stage: 'STAGE_SUCCESS',
  version: '4.1',
  fraction_ai: 0.3,
  fraction_ai_assisted: 0.1,
  fraction_human: 0.6,
  windows: [
    { text: `${FLAGGED} `, label: 'AI-Generated', confidence: 'High' },
    { text: 'We visited the farms near Punakha and asked people about water, seeds and roads.', label: 'Human Written', confidence: 'High' },
  ],
  ...over,
});
const review = { clarity: 7, structure: 6, content: 8, summary: 'A clear report.', strengths: ['Uses interviews'], improvements: ['Add a conclusion'] };
const openaiAnswer = (body) => ({
  model: 'gpt-5.4-mini',
  choices: [{ message: { content: typeof body === 'string' ? body : JSON.stringify(body) } }],
  usage: { prompt_tokens: 1200, completion_tokens: 300 },
});

beforeEach(() => {
  calls = [];
  logged = [];
  answers = {
    submit: () => ({ task_id: 'task-1' }),
    poll: () => pangramResult(),
    openai: () => openaiAnswer(review),
    grammar: () => ({ matches: [] }),
  };
  console.error = (...args) => logged.push(args.join(' '));
  for (const n of NAMES) delete process.env[n];
  Object.assign(process.env, {
    FLAG_AI_PROVIDER: 'openai',
    PANGRAM_API_KEY: 'pangram-secret',
    OPENAI_API_KEY: 'openai-secret',
    LANGUAGETOOL_URL: 'http://grammar.test/',
  });
  axios.defaults.adapter = async (config) => {
    calls.push(config);
    const { url, method } = config;
    let out;
    if (url.startsWith('https://text.external-api.pangram.com/task')) out = method === 'post' ? answers.submit() : answers.poll();
    else if (url.startsWith('https://api.openai.com/')) out = answers.openai();
    else if (url === 'http://grammar.test/v2/check') out = answers.grammar(new URLSearchParams(String(config.data)));
    else throw new Error(`unexpected request: ${url}`);
    if (out?.fail) {
      const response = { status: out.fail, data: out.data ?? {}, headers: {}, config };
      throw Object.assign(new Error(`status ${out.fail}`), { response });
    }
    return { data: out, status: 200, statusText: 'OK', headers: {}, config };
  };
});

after(() => {
  axios.defaults.adapter = realAdapter;
  console.error = realError;
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('Pangram', () => {
  test('waits for the task, then returns percentages and the flagged sentence', async () => {
    let polls = 0;
    answers.poll = () => (++polls < 3 ? { stage: 'STAGE_PREPROCESSING' } : pangramResult());
    const out = await detectAIWithPangram(TEXT, { pollMs: 1 });
    assert.equal(out.available, true);
    assert.equal(out.aiScore, 30);
    assert.equal(out.assistedScore, 10);
    assert.deepEqual(out.flaggedSegments.map((f) => f.text), [FLAGGED]);
    assert.match(out.flaggedSegments[0].reason, /signal, not proof/);
    const sent = JSON.parse(calls[0].data);
    assert.deepEqual(Object.keys(sent).sort(), ['model', 'public_dashboard_link', 'text']);
    assert.equal(sent.public_dashboard_link, false);
  });

  test('low-confidence and AI-assisted passages are not flagged', async () => {
    answers.poll = () =>
      pangramResult({ windows: [{ text: FLAGGED, label: 'AI-Generated', confidence: 'Low' }, { text: FLAGGED, label: 'AI-Assisted', confidence: 'High' }] });
    assert.deepEqual((await detectAIWithPangram(TEXT)).flaggedSegments, []);
  });

  test('short text and a missing key make no request', async () => {
    assert.equal((await detectAIWithPangram('Only a few words here.')).reason, 'too-short');
    delete process.env.PANGRAM_API_KEY;
    assert.equal((await detectAIWithPangram(TEXT)).reason, 'no-key');
    assert.equal(calls.length, 0);
  });

  test('failures become a reason, and neither the text nor the key is logged', async () => {
    for (const [fail, reason] of [[402, 'no-credit'], [401, 'bad-key'], [429, 'rate-limited'], [503, 'error']]) {
      answers.submit = () => ({ fail });
      assert.deepEqual(await detectAIWithPangram(TEXT, { retryMs: 1 }), { available: false, reason });
    }
    assert.doesNotMatch(logged.join('\n'), /pangram-secret|Bhutan/);
  });

  test('a task that never ends, fails, or answers nonsense is unavailable', async () => {
    answers.poll = () => ({ stage: 'STAGE_PREPROCESSING' });
    assert.equal((await detectAIWithPangram(TEXT, { pollMs: 5, totalMs: 20 })).reason, 'timeout');
    answers.poll = () => ({ stage: 'STAGE_FAILED' });
    assert.equal((await detectAIWithPangram(TEXT)).reason, 'error');
    answers.poll = () => pangramResult({ fraction_ai: 30 });
    assert.equal((await detectAIWithPangram(TEXT)).reason, 'bad-response');
  });
});

describe('OpenAI', () => {
  test('returns scores out of 100 and feedback, and sends only the text', async () => {
    const out = await reviewWritingWithOpenAI(TEXT);
    assert.equal(out.writingScore, 70);
    assert.equal(out.clarity, 70);
    assert.deepEqual(out.improvements, ['Add a conclusion']);
    const sent = JSON.parse(calls[0].data);
    assert.equal(sent.store, false);
    assert.equal(sent.messages[1].content, TEXT);
    assert.equal(sent.response_format.json_schema.strict, true);
  });

  test('no credit is named and not retried', async () => {
    answers.openai = () => ({ fail: 429, data: { error: { code: 'credit_balance_exhausted', type: 'insufficient_quota' } } });
    assert.deepEqual(await reviewWritingWithOpenAI(TEXT, { retryMs: 1 }), { available: false, reason: 'no-credit' });
    assert.equal(calls.length, 1);
  });

  test('a busy answer is tried once more', async () => {
    let n = 0;
    answers.openai = () => (++n === 1 ? { fail: 500 } : openaiAnswer(review));
    assert.equal((await reviewWritingWithOpenAI(TEXT, { retryMs: 1 })).available, true);
  });

  test('an out-of-range score, a cut-off answer or a refusal is not used', async () => {
    for (const bad of [{ ...review, clarity: 70 }, '{"clarity": 7, "struc', '']) {
      answers.openai = () => openaiAnswer(bad);
      assert.equal((await reviewWritingWithOpenAI(TEXT)).reason, 'bad-response');
    }
  });
});

describe('LanguageTool', () => {
  const match = (text, word, over = {}) => ({ message: 'Possible mistake.', offset: text.indexOf(word), length: word.length, replacements: [{ value: 'fix' }], rule: { issueType: 'grammar' }, ...over });

  test('counts mistakes but not names', async () => {
    const text = 'Tshering go to the market and Dorji are happy with teh price of 20 ngultrum.';
    answers.grammar = () => ({
      matches: [match(text, 'go'), match(text, 'teh', { rule: { issueType: 'misspelling' } }), match(text, 'Tshering', { rule: { issueType: 'misspelling' } }), match(text, 'ngultrum', { rule: { issueType: 'misspelling' } })],
    });
    const out = await checkGrammarWithLanguageTool(text);
    assert.equal(out.grammarErrors, 2);
    assert.deepEqual(out.feedback, ['“go” → “fix”: Possible mistake.', '“teh” → “fix”: Possible mistake.']);
  });

  test('long text is sent in parts that add up to the whole', () => {
    const text = 'One sentence here. '.repeat(50);
    const parts = splitText(text, 100);
    assert.ok(parts.every((p) => p.length <= 100));
    assert.equal(parts.join('').trim(), text.trim());
  });

  test('not set up: no request', async () => {
    delete process.env.LANGUAGETOOL_URL;
    assert.equal((await checkGrammarWithLanguageTool(TEXT)).reason, 'no-url');
    assert.equal(calls.length, 0);
  });
});

describe('the report', () => {
  const submit = () => analyzeSubmission({ text: TEXT, userId: 'u1', studentName: 'Student One', fileId: 'f1', groupId: 'g1', fileName: 'Essay' });

  test('carries all three results', async () => {
    const { report } = await submit();
    assert.equal(report.scores.aiUsageScore, 30);
    assert.equal(report.scores.writingQualityScore, 70);
    assert.equal(report.metrics.grammar, 100);
    assert.equal(report.metrics.coherence, 70);
    assert.equal(report.feedback.summary, 'A clear report.');
    assert.ok(report.feedback.strengths.includes('Uses interviews'));
    assert.deepEqual(report.metrics.providers, { aiDetector: 'ok', writing: 'ok', grammar: 'ok' });
    // Nothing about the student leaves the server.
    assert.doesNotMatch(calls.map((c) => String(c.data)).join('\n'), /Student One|u1|Essay/);
  });

  test('the three services run at the same time, not one after another', async () => {
    const answer = axios.defaults.adapter;
    let open = 0;
    let most = 0;
    const started = new Set();
    axios.defaults.adapter = async (config) => {
      started.add(new URL(config.url).host);
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 30));
      open -= 1;
      return answer(config);
    };
    const { report } = await submit();
    assert.deepEqual([...started].sort(), ['api.openai.com', 'grammar.test', 'text.external-api.pangram.com']);
    assert.ok(most >= 3, 'Pangram, OpenAI and LanguageTool were waiting together');
    assert.deepEqual(report.metrics.providers, { aiDetector: 'ok', writing: 'ok', grammar: 'ok' });
  });

  test('says what was not checked when one service is down', async () => {
    answers.openai = () => ({ fail: 429, data: { error: { code: 'insufficient_quota' } } });
    answers.submit = () => ({ fail: 402 });
    const { report } = await submit();
    assert.equal(report.aiDetectionAvailable, false);
    assert.equal(report.writingAnalysisAvailable, false);
    assert.match(report.feedback.summary, /AI-likelihood: not checked, Writing quality: not checked/);
    assert.ok(!report.feedback.strengths.some((s) => /student-authored/.test(s)));
    assert.equal(report.metrics.providers.writing, 'no-credit');
    assert.equal(report.recommendation, 'Manual review');
    assert.equal(report.suggestedGrade, null);
  });

  test('everything down: the submission still succeeds', async () => {
    delete process.env.LANGUAGETOOL_URL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.PANGRAM_API_KEY;
    const { report } = await submit();
    assert.equal(report.aiEvaluation, 'unavailable');
  });

  test('detection switched off: Pangram is not called', async () => {
    process.env.FLAG_AI_DETECTION_ENABLED = 'false';
    const { report } = await submit();
    assert.equal(report.metrics.providers.aiDetector, 'disabled');
    assert.ok(!calls.some((c) => /pangram/.test(c.url)));
  });

  test('a long document is cut at the limit, and the report says so', async () => {
    process.env.ANALYSIS_MAX_WORDS = '60';
    const { report } = await submit();
    assert.equal(report.metrics.analysedWords, 60);
    assert.equal(JSON.parse(calls.find((c) => /openai/.test(c.url)).data).messages[1].content.split(/\s+/).length, 60);
    assert.deepEqual(limitWords('a b\nc d', 3), { text: 'a b\nc', truncated: true });
    assert.equal(limitWords('x'.repeat(100), 3).text.length, 24); // writing without spaces is cut too
  });

  test('PEER-74: says what the paid services billed, and keeps it off the report', async () => {
    const { report, usage } = await submit();
    assert.deepEqual(usage, { pangramWords: TEXT.split(/\s+/).length, openaiInputTokens: 1200, openaiOutputTokens: 300 });
    assert.equal(report.usage, undefined);
    assert.doesNotMatch(JSON.stringify(report), /openaiInputTokens/);
  });

  test('PEER-74: OpenAI billed tokens even when its answer could not be used', async () => {
    answers.openai = () => ({ ...openaiAnswer('not json'), usage: { prompt_tokens: 900, completion_tokens: 40 } });
    const { report, usage } = await submit();
    assert.equal(report.writingAnalysisAvailable, false);
    assert.deepEqual([usage.openaiInputTokens, usage.openaiOutputTokens], [900, 40]);
  });

  test('PEER-74: pool low, so only the writing is checked and Pangram is not called', async () => {
    const { report, usage } = await analyzeSubmission({ text: TEXT, userId: 'u1', fileId: 'f1', groupId: 'g1', fileName: 'Essay' }, { detection: false });
    assert.ok(!calls.some((c) => /pangram/.test(c.url)));
    assert.equal(report.aiDetectionAvailable, false);
    assert.equal(report.writingAnalysisAvailable, true);
    assert.equal(report.metrics.providers.aiDetector, 'pool-low');
    assert.equal(usage.pangramWords, 0);
  });

  test('PEER-74: no paid call, nothing billed', async () => {
    const { usage } = await analyzeSubmission({ text: TEXT }, { useAi: false, reason: 'SPEND_CAP' });
    assert.deepEqual(usage, { pangramWords: 0, openaiInputTokens: 0, openaiOutputTokens: 0 });
    assert.equal(calls.length, 0);
  });
});
