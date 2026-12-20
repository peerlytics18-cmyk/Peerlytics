// Which services analyse a text, chosen by the ai_provider flag:
//   openai: Pangram (AI likelihood), OpenAI (writing quality), LanguageTool (grammar)
//   legacy: Hugging Face (AI likelihood), Virtual Writing Tutor (grammar)
// They run at the same time, and one being down never stops the others or the submission. A
// missing result is reported as missing; a chat model never stands in for the AI detector.
import { getFlag } from '../src/flags/index.js';
import { detectAIWithHuggingFace } from './huggingFaceService.js';
import { checkGrammarWithVWT } from './vwtService.js';
import { detectAIWithPangram } from './pangramService.js';
import { reviewWritingWithOpenAI } from './openaiWritingService.js';
import { checkGrammarWithLanguageTool } from './languageToolService.js';
import { limitWords } from './providerSupport.js';

const DEFAULT_MAX_WORDS = 10_000; // Pangram and OpenAI charge by length
export const maxWords = () => Number(process.env.ANALYSIS_MAX_WORDS) || DEFAULT_MAX_WORDS;
const DISABLED = { available: false, reason: 'disabled' };

const status = (r) => (r.available ? 'ok' : r.reason || 'unavailable');

/**
 * Returns the `ai` object buildSubmissionReport expects, with `usage` (what the paid services
 * billed, PEER-74) beside it. detection false: the pool had words for one service only, so the AI
 * detector is skipped and only the writing analysis runs (the report says why).
 */
export async function runAnalysis(text, { detection = true } = {}) {
  const [provider, detectionOn] = await Promise.all([getFlag('ai_provider'), getFlag('ai_detection_enabled')]);
  const skip = detectionOn && !detection ? POOL_LOW : null;
  return provider === 'openai' ? runNew(text, detectionOn, skip) : runLegacy(text, detectionOn, skip);
}

const POOL_LOW = { available: false, reason: 'pool-low' };
const noUsage = () => ({ pangramWords: 0, openaiInputTokens: 0, openaiOutputTokens: 0 });

async function runNew(fullText, detectionOn, skip) {
  const limit = maxWords();
  const { text, truncated } = limitWords(fullText, limit);
  const [detection, writing, grammar] = await Promise.all([
    skip || (detectionOn ? detectAIWithPangram(text) : DISABLED),
    reviewWritingWithOpenAI(text),
    checkGrammarWithLanguageTool(text),
  ]);
  return {
    aiAvailable: detection.available || writing.available || grammar.available,
    aiDetectionAvailable: detection.available,
    writingAnalysisAvailable: writing.available,
    aiGeneratedProbability: detection.available ? detection.aiScore : 0,
    aiScore: detection.available ? 100 - detection.aiScore : 0,
    writingQualityScore: writing.available ? writing.writingScore : 50,
    flaggedSegments: detection.available ? detection.flaggedSegments : [],
    ...(writing.available && { review: { summary: writing.summary, strengths: writing.strengths, improvements: writing.improvements } }),
    metrics: {
      classification: detection.available ? detection.classification : 'Unknown',
      ...(detection.available && { aiAssistedPercent: detection.assistedScore, aiDetectorModel: detection.model }),
      // The axes utils/behaviorGrade.js reads (writingFromReport).
      ...(writing.available && { coherence: writing.clarity, argumentStrength: writing.structure, writingModel: writing.model }),
      ...(grammar.available && { grammar: grammar.grammarScore }),
      grammarErrors: grammar.available ? grammar.grammarErrors : null,
      feedbackSuggestions: grammar.available ? grammar.feedback : [],
      ...(truncated && { analysedWords: limit }),
      providers: { aiDetector: status(detection), writing: status(writing), grammar: status(grammar) },
    },
    usage: {
      pangramWords: detection.available ? Number(detection.words) || 0 : 0,
      openaiInputTokens: Number(writing.usage?.inputTokens) || 0,
      openaiOutputTokens: Number(writing.usage?.outputTokens) || 0,
    },
  };
}

async function runLegacy(text, detectionOn, skip) {
  const [detection, writing] = await Promise.all([
    skip || (detectionOn ? detectAIWithHuggingFace(text) : DISABLED),
    checkGrammarWithVWT(text),
  ]);
  return {
    aiAvailable: detection.available || writing.available,
    aiDetectionAvailable: detection.available,
    writingAnalysisAvailable: writing.available,
    aiGeneratedProbability: detection.available ? detection.aiScore : 0,
    aiScore: detection.available ? 100 - detection.aiScore : 0,
    writingQualityScore: writing.available ? writing.writingScore : 50,
    flaggedSegments: detection.available ? detection.flaggedSegments || [] : [],
    metrics: {
      classification: detection.available ? detection.classification : 'Unknown',
      grammarErrors: writing.available ? writing.grammarErrors : 0,
      feedbackSuggestions: writing.available ? writing.feedback : [],
      providers: { aiDetector: status(detection), vwt: status(writing) },
    },
    usage: noUsage(), // Hugging Face and Virtual Writing Tutor are not priced here
  };
}
