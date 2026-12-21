import test from 'node:test';
import assert from 'node:assert/strict';
import { capState, costOf, formatUsd, hasPrices, rateAge, usedAnything } from './aiCost.js';

const PRICING = { pangramUsdPer1000Words: 0.5, openaiInputUsdPer1M: 0.25, openaiOutputUsdPer1M: 2, usdToNu: 86.5, rateOn: '2026-12-01', monthlyCapUsd: 100 };

test('rate age uses calendar days and warns only after day 30', () => {
  assert.equal(rateAge('2026-10-12', Date.parse('2026-11-11T23:59:00Z')), 30);
  assert.equal(rateAge('2026-10-12', Date.parse('2026-11-12T00:00:00Z')), 31);
  assert.equal(rateAge('2026-02-30', Date.now()), null);
  assert.equal(rateAge(null, Date.now()), null);
});

test('PEER-74: the cost of one analysis from Pangram words and OpenAI tokens, in USD and Nu', () => {
  const c = costOf({ pangramWords: 3000, openaiInputTokens: 4000, openaiOutputTokens: 500 }, PRICING);
  // 3 × 0.5 = 1.5; 4000/1e6 × 0.25 = 0.001 and 500/1e6 × 2 = 0.001
  assert.deepEqual(c, { pangramUsd: 1.5, openaiUsd: 0.002, usd: 1.502, nu: 129.92, usdToNu: 86.5, rateOn: '2026-12-01' });
  assert.equal(costOf({}, PRICING).usd, 0);
});

test('without prices nothing is guessed; without a rate there is no Nu', () => {
  assert.equal(hasPrices(null), false);
  assert.equal(hasPrices({ ...PRICING, openaiOutputUsdPer1M: '' }), false);
  assert.deepEqual(costOf({ pangramWords: 1000 }, null), { pangramUsd: null, openaiUsd: null, usd: null, nu: null, usdToNu: null, rateOn: null });
  const noRate = costOf({ pangramWords: 1000 }, { ...PRICING, usdToNu: null });
  assert.equal(noRate.usd, 0.5);
  assert.equal(noRate.nu, null);
});

test('a record is written only when a service billed something', () => {
  assert.equal(usedAnything({}), false);
  assert.equal(usedAnything({ openaiOutputTokens: 1 }), true);
});

test('the monthly cap: none, ok, near at 80%, reached; 0 stops every paid call', () => {
  assert.deepEqual(capState(50, null), { level: 'none', share: 0, left: null });
  assert.equal(capState(50, 100).level, 'ok');
  assert.equal(capState(80, 100).level, 'near');
  assert.deepEqual(capState(120, 100), { level: 'reached', share: 1, left: 0 });
  assert.equal(capState(0, 0).level, 'reached');
  assert.equal(capState(10, 100).left, 90);
});

test('dollars are shown with enough places for small amounts', () => {
  assert.equal(formatUsd(0.0123), 'US$0.0123');
  assert.equal(formatUsd(1234.5), 'US$1,234.50');
  assert.equal(formatUsd(null), '—');
});
