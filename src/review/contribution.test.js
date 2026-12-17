import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COPIED_IN, RESTORED,
  NOT_RECORDED,
  authorColour,
  authorName,
  blockDetails,
  isUsable,
  pastesIn,
  sectionBreakdown,
  segmentsFor,
  summarize,
} from './contribution.js';

const AUTHORSHIP = {
  version: 1,
  authors: [
    { uid: 'pema', name: 'Pema', inserted: 400, sessions: 3, bulk: 1 },
    { uid: 'dorji', name: 'Dorji', inserted: 90, sessions: 1, bulk: 0 },
    { uid: 'gone', name: null, inserted: 5, sessions: 1, bulk: 0 },
  ],
  blocks: [
    { n: 5, title: true, section: 0, runs: [] },
    { n: 30, section: 0, runs: [0, 20, 1, 10], from: 100, to: 300, origin: 1 },
    { n: 5, title: true, section: 1, runs: [] },
    { n: 50, section: 1, runs: [NOT_RECORDED, 10, 0, 40], from: 200, to: 250, origin: 0 },
    { n: 10, section: 1, runs: [COPIED_IN, 10] },
  ],
};
const SECTIONS = [
  { title: 'Intro', ownerId: 'dorji', ownerName: 'Dorji' },
  { title: 'Method', ownerId: 'sonam', ownerName: 'Sonam' },
];

test('each author keeps a fixed colour; nobody and past eight are grey', () => {
  assert.equal(authorColour(0), '#257de0');
  assert.equal(authorColour(0, true), '#338ced');
  assert.equal(authorColour(7), '#ec4647');
  assert.equal(authorColour(8), '#8a8a8a');
  assert.equal(authorColour(NOT_RECORDED, true), '#9c9c9c');
});

test('names: people by name, a removed account plainly, and the kinds of nobody', () => {
  assert.equal(authorName(AUTHORSHIP, 0), 'Pema');
  assert.equal(authorName(AUTHORSHIP, 2), 'A former member');
  assert.equal(authorName(AUTHORSHIP, NOT_RECORDED), 'Not recorded');
  assert.match(authorName(AUTHORSHIP, COPIED_IN), /Copied in/);
  assert.match(authorName(AUTHORSHIP, RESTORED), /earlier version/);
  assert.equal(isUsable(AUTHORSHIP), true);
  assert.equal(isUsable(null), false);
  assert.equal(isUsable({ version: 2, authors: [], blocks: [] }), false);
});

test('shares are of all the text, with what nobody is credited with shown apart', () => {
  const out = summarize(AUTHORSHIP);
  assert.equal(out.total, 90);
  assert.deepEqual(out.people.map((p) => [p.name, p.chars, p.share]), [['Pema', 60, 66.7], ['Dorji', 10, 11.1], ['A former member', 0, 0]]);
  assert.deepEqual(out.nobody.map((p) => [p.a, p.chars]), [[NOT_RECORDED, 10], [COPIED_IN, 10]]);
  assert.equal(out.people[0].sessions, 3);
});

test('per section: owner and who actually wrote it', () => {
  const rows = sectionBreakdown(AUTHORSHIP, SECTIONS);
  assert.deepEqual(rows.map((r) => [r.title, r.ownerName, r.total]), [['Intro', 'Dorji', 30], ['Method', 'Sonam', 60]]);
  assert.deepEqual(rows[0].by, [{ a: 0, chars: 20, share: 67 }, { a: 1, chars: 10, share: 33 }]);
  assert.equal(sectionBreakdown({ ...AUTHORSHIP, blocks: [AUTHORSHIP.blocks[1]] })[0].title, 'Whole document');
});

test('a block is split across its text nodes by author, and not at all when lengths differ', () => {
  const block = { n: 30, runs: [0, 20, 1, 10] };
  assert.deepEqual(segmentsFor([12, 18], block), [
    [{ start: 0, end: 12, a: 0 }],
    [{ start: 0, end: 8, a: 0 }, { start: 8, end: 18, a: 1 }],
  ]);
  assert.deepEqual(segmentsFor([30], block), [[{ start: 0, end: 20, a: 0 }, { start: 20, end: 30, a: 1 }]]);
  assert.equal(segmentsFor([29], block), null);
  assert.deepEqual(segmentsFor([], { n: 0, runs: [] }), []);
  assert.deepEqual(segmentsFor([0, 5], { n: 5, runs: [1, 5] }), [[], [{ start: 0, end: 5, a: 1 }]]);
});

test('pastes are matched to a paragraph by their text, never by guesswork', () => {
  const events = [
    { userId: 'pema', userName: 'Pema', contentSnippet: 'Rivers carry   sediment to the plains each year.', timestamp: 5 },
    { userId: 'dorji', userName: 'Dorji', contentSnippet: 'short' },
    { userId: 'dorji', userName: 'Dorji', contentSnippet: 'Something else entirely, not in here.' },
  ];
  const text = 'Background. Rivers carry sediment to the plains each year. More.';
  assert.deepEqual(pastesIn(text, events).map((e) => e.userId), ['pema']);
  assert.deepEqual(pastesIn('tiny', events), []);
});

test('the side panel: section, owner, writers, who started it, later writers, when, pastes', () => {
  const d = blockDetails(AUTHORSHIP, 1, { sections: SECTIONS, blockText: 'x', pasteEvents: [] });
  assert.deepEqual(d.section, { title: 'Intro', ownerId: 'dorji', ownerName: 'Dorji' });
  assert.deepEqual(d.writers.map((w) => [w.name, w.share]), [['Pema', 67], ['Dorji', 33]]);
  assert.deepEqual(d.origin, { a: 1, name: 'Dorji' });
  assert.deepEqual(d.later, [{ a: 0, name: 'Pema' }]);
  assert.equal(d.from, 100);
  assert.equal(d.ownerWrote, true);

  const method = blockDetails(AUTHORSHIP, 3, { sections: SECTIONS });
  assert.equal(method.ownerWrote, false); // Sonam owns it, Pema wrote it
  assert.deepEqual(method.writers.map((w) => w.a), [0, NOT_RECORDED]);
  assert.equal(blockDetails(AUTHORSHIP, 4, { sections: SECTIONS }).origin, null);
  assert.equal(blockDetails(AUTHORSHIP, 0).isTitle, true);
  assert.equal(blockDetails(AUTHORSHIP, 99), null);
});
