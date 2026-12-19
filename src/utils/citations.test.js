import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citeHref, citeText, insideLink, newRefId, normalizeRefs, normalizeSource, referenceParts, referenceText, sortedSources, updateCiteText, usedRefs } from './citations.js';

const article = { type: 'article', authors: 'Dorji, Karma Tshering\nLhamo, Pema', year: '2023', title: 'Rain in the east', journal: 'Journal of Rain', volume: '12', issue: '3', pages: '45-52', url: '10.1000/xyz123' };

test('reference list entries follow APA 7', () => {
  assert.equal(referenceText(article), 'Dorji, K. T., & Lhamo, P. (2023). Rain in the east. Journal of Rain, 12(3), 45–52. https://doi.org/10.1000/xyz123');
  assert.deepEqual(referenceParts(article).filter((p) => p.italic).map((p) => p.text), ['Journal of Rain, 12']);
  assert.equal(referenceText({ type: 'book', authors: 'Smith, Jean-Paul', year: '2019', title: 'Rivers', edition: '2nd ed.', publisher: 'River Press' }), 'Smith, J.-P. (2019). Rivers (2nd ed.). River Press.');
  assert.equal(
    referenceText({ type: 'chapter', authors: 'Wangmo', year: '2020', title: 'Floods', editors: 'Roy, Anil\nSen, B.', book: 'Water', pages: '1-9', publisher: 'ABC' }),
    'Wangmo. (2020). Floods. In A. Roy & B. Sen (Eds.), Water (pp. 1–9). ABC.'
  );
  // No author: the title comes first. No date: n.d. The site is left out when it is the author.
  assert.equal(referenceText({ type: 'web', title: 'What is rain?', site: 'Met Office', url: 'example.org/rain' }), 'What is rain? (n.d.). Met Office. https://example.org/rain');
  assert.equal(referenceText({ type: 'web', authors: 'WHO', year: '2022, May 4', title: 'Water', site: 'WHO' }), 'WHO. (2022, May 4). Water.');
});

test('more than 20 authors are shortened', () => {
  const authors = Array.from({ length: 22 }, (_, i) => `A${i + 1}`).join('\n');
  assert.match(referenceText({ type: 'book', authors, year: '2020', title: 'T' }), /A18, A19, \. \. \. A22\. \(2020\)/);
});

test('citations in the text', () => {
  const one = { type: 'book', authors: 'Wangmo, Sonam', year: '2021b', title: 'X' };
  const many = { type: 'book', authors: 'Roy, A\nSen, B\nDas, C', year: '2020', title: 'Y' };
  assert.equal(citeText([article]), '(Dorji & Lhamo, 2023)');
  assert.equal(citeText([article], { page: '4' }), '(Dorji & Lhamo, 2023, p. 4)');
  assert.equal(citeText([article], { page: 'pp. 4-6', narrative: true }), 'Dorji and Lhamo (2023, pp. 4–6)');
  assert.equal(citeText([one, many, article]), '(Dorji & Lhamo, 2023; Roy et al., 2020; Wangmo, 2021b)');
  assert.equal(citeText([{ type: 'web', title: 'A very long title of a page about rain' }]), '(“A very long title of”, n.d.)');
});

test('correcting a source changes its citations and keeps the page', () => {
  const after = { ...article, authors: 'Dorji, Karma', year: '2024' };
  assert.equal(updateCiteText('(Dorji & Lhamo, 2023, p. 4)', article, after), '(Dorji, 2024, p. 4)');
  assert.equal(updateCiteText('Dorji and Lhamo (2023)', article, after), 'Dorji (2024)');
  assert.equal(updateCiteText('my own words', article, after), 'my own words');
});

test('links inside the document are recognised, nothing else is', () => {
  const [a, b] = [newRefId(), newRefId()];
  assert.deepEqual(insideLink(citeHref([a, b])), { kind: 'cite', ids: [a, b] });
  assert.deepEqual(insideLink('#fn-abcdef12'), { kind: 'fn', ids: ['abcdef12'] });
  assert.equal(insideLink('#eq-abcdef12').kind, 'eq');
  for (const bad of ['#top', '#cite-', '#fn-abcdef+abcdeg', '#cite-"><script>', 'https://example.org/#fn-abcdef', null]) assert.equal(insideLink(bad), null);
});

test('stored sources and notes are cleaned', () => {
  const refs = normalizeRefs({
    sources: { abcdef1: { type: 'book', title: ' Rivers\u0007 ', year: '2020', journal: 'not for a book', evil: 1 }, abcdef2: { title: '' }, 'bad id': { title: 'x' }, abcdef3: 'text' },
    notes: { abcdef4: 'See\nhere', abcdef5: 7, abcdef6: 'x'.repeat(900) },
  });
  assert.deepEqual(refs.sources, { abcdef1: { type: 'book', title: 'Rivers', year: '2020' } });
  assert.equal(refs.notes.abcdef4, 'See here');
  assert.equal(refs.notes.abcdef5, undefined);
  assert.equal(refs.notes.abcdef6.length, 600);
  assert.equal(normalizeSource({ type: 'constructor', title: 'T' }).type, 'web');
  assert.deepEqual(normalizeRefs(null), { sources: {}, notes: {} });
});

test('only what the text uses is kept at hand-in, within a size', () => {
  const refs = { sources: { aaaaaa: { type: 'web', title: 'A' }, bbbbbb: { type: 'web', title: 'B' }, cccccc: { type: 'web', title: 'C' } }, notes: { dddddd: 'note', eeeeee: 'other' } };
  const html = '<p><a href="#cite-aaaaaa+bbbbbb">x</a><a href="#fn-dddddd">*</a><a href="#cite-zzzzzz">gone</a></p>';
  assert.deepEqual(usedRefs(html, refs), { sources: { aaaaaa: refs.sources.aaaaaa, bbbbbb: refs.sources.bbbbbb }, notes: { dddddd: 'note' } });
  assert.deepEqual(usedRefs(html, refs, 40), { sources: { aaaaaa: refs.sources.aaaaaa }, notes: {} });
  assert.deepEqual(sortedSources({ x: { type: 'web', title: 'b' }, y: { type: 'web', title: 'A' } }).map(([id]) => id), ['y', 'x']);
});

test('PEER-57: Harvard and IEEE reference entries and citations', async () => {
  const { citeReading, citeStyleOf, citeTextIn, listedSources, referencePartsIn, referenceTextIn } = await import('./citations.js');
  const art = { type: 'article', authors: 'Dorji, Karma Tenzin\nLhamo, Pema', year: '2023', title: 'Rain in the east', journal: 'Journal of Rain', volume: '12', issue: '3', pages: '45-52', url: 'doi:10.1000/xyz123' };
  const bk = { type: 'book', authors: 'Smith, Jean-Paul', year: '2019', title: 'Rivers', edition: '2nd ed.', publisher: 'River Press' };
  const ch = { type: 'chapter', authors: 'Wangmo', year: '2020', title: 'Floods', editors: 'Roy, Anil\nSen, B.', book: 'Water', pages: '1-9', publisher: 'ABC' };
  const four = { type: 'report', authors: 'A, B\nC, D\nE, F\nG, H', year: '2021', title: 'Big' };
  assert.equal(referenceTextIn(art, 'harvard'), 'Dorji, K.T. and Lhamo, P. (2023) ‘Rain in the east’, Journal of Rain, 12(3), pp. 45–52. Available at: https://doi.org/10.1000/xyz123.');
  assert.equal(referenceTextIn(bk, 'harvard'), 'Smith, J.-P. (2019) Rivers. 2nd ed. River Press.');
  assert.equal(referenceTextIn(ch, 'harvard'), 'Wangmo (2020) ‘Floods’, in A. Roy and B. Sen (eds) Water. ABC, pp. 1–9.');
  assert.match(referenceTextIn(four, 'harvard'), /^A, B\. et al\. \(2021\)/);
  assert.deepEqual(referencePartsIn(bk, 'harvard').filter((p) => p.italic).map((p) => p.text), ['Rivers']);
  assert.equal(referenceTextIn(art, 'ieee'), 'K. T. Dorji and P. Lhamo, “Rain in the east,” Journal of Rain, vol. 12, no. 3, pp. 45–52, 2023. doi: 10.1000/xyz123.');
  assert.equal(referenceTextIn(bk, 'ieee'), 'J.-P. Smith, Rivers, 2nd ed. River Press, 2019.');
  assert.equal(referenceTextIn(ch, 'ieee'), 'Wangmo, “Floods,” in Water, A. Roy and B. Sen, Eds. ABC, 2020, pp. 1–9.');
  assert.equal(referenceTextIn(art, 'nonsense'), referenceTextIn(art, 'apa'));
  assert.equal(citeStyleOf('x'), 'apa');

  const src = [['a', art], ['b', bk]];
  assert.equal(citeTextIn('harvard', [src[0]], { page: '4' }), '(Dorji and Lhamo, 2023, p. 4)');
  assert.equal(citeTextIn('harvard', [['f', four]]), '(A et al., 2021)');
  assert.equal(citeTextIn('harvard', [['w', { type: 'web', title: 'Water' }]]), '(Water, no date)');
  assert.equal(citeTextIn('harvard', src, { narrative: true }), 'Dorji and Lhamo (2023) and Smith (2019)');
  const number = (id) => (id === 'a' ? 1 : 2);
  assert.equal(citeTextIn('ieee', [src[0]], { page: '4-6', number }), '[1, pp. 4–6]');
  assert.equal(citeTextIn('ieee', src, { number }), '[1], [2]');
  assert.equal(citeTextIn('ieee', src, { narrative: true, number }), 'Dorji and Lhamo [1] and Smith [2]');
  assert.equal(citeTextIn('ieee', [src[0]]), '[?]');
  assert.equal(citeTextIn('apa', src), '(Dorji & Lhamo, 2023; Smith, 2019)');

  assert.deepEqual(citeReading('(Dorji & Lhamo, 2023, p. 4)'), { narrative: false, page: '4' });
  assert.deepEqual(citeReading('Dorji (2023)'), { narrative: true, page: '' });
  assert.deepEqual(citeReading('[1, pp. 4–6]'), { narrative: false, page: '4–6' });
  assert.deepEqual(listedSources({ a: art, b: bk }, 'ieee', ['b', 'x', 'a']).map(([id]) => id), ['b', 'a']);
  assert.deepEqual(listedSources({ b: bk, a: art }, 'harvard').map(([id]) => id), ['a', 'b']);
});
