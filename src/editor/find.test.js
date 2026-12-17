import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { EditorState, NodeSelection } from 'prosemirror-state';
import { schema } from './schema.js';
import { fragmentToHtml, htmlToDoc } from './html.js';
import { setImage } from './commands.js';
import { TOOL, findKey, findMatches, findPlugin, findStep, replaceAll, replaceCurrent, search } from './find.js';

const dom = new Window().document;
const stateOf = (html) => EditorState.create({ schema, doc: htmlToDoc(html, { dom }), plugins: [findPlugin()] });
const run = (state, cmd) => {
  let next = state;
  assert.equal(cmd(state, (tr) => { next = state.apply(tr); next.lastTr = tr; }), true);
  return next;
};
const html = (state) => fragmentToHtml(state.doc, { dom });

test('finds across bold text and line breaks, with or without case, and takes symbols as they are', () => {
  const { doc } = stateOf('<p>Water and wa<strong>ter</strong>.</p><p>a<br>water (1+1)</p>');
  assert.equal(findMatches(doc, 'water').length, 3);
  assert.equal(findMatches(doc, 'water', true).length, 2);
  const [m] = findMatches(doc, '(1+1)');
  assert.equal(doc.textBetween(m.from, m.to), '(1+1)');
  assert.deepEqual(findMatches(doc, ''), []);
});

test('next and previous go round; replacing keeps the style and is marked as a tool', () => {
  let state = run(stateOf('<p>cat <strong>cat</strong> cat</p>'), search('cat', false));
  assert.equal(findKey.getState(state).matches.length, 3);
  state = run(state, findStep(-1));
  assert.equal(findKey.getState(state).index, 2);
  state = run(run(state, findStep(1)), replaceCurrent('dog'));
  assert.equal(html(state), '<p>dog <strong>cat</strong> cat</p>');
  state = run(state, replaceAll('category'));
  assert.equal(html(state), '<p>dog <strong>category</strong> category</p>');
  assert.equal(state.lastTr.getMeta(TOOL), true);
  state = run(state, replaceAll(''));
  assert.equal(findKey.getState(state).matches.length, 0);
});

test('a picture keeps its width, place and caption, and refuses others', () => {
  let state = stateOf('<img src="data:image/png;base64,iVBORw0KGgo=" alt="x">');
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0)));
  state = run(run(run(state, setImage({ width: 50 })), setImage({ align: 'right' })), setImage({ caption: '  Rain  in "May" ' }));
  assert.match(html(state), /data-width="50" data-align="right" data-caption="Rain in &quot;May&quot;"/);
  assert.deepEqual(htmlToDoc(html(state), { dom }).firstChild.attrs, state.doc.firstChild.attrs);
  state = run(state, setImage({ width: 33, align: 'x', caption: '' }));
  assert.doesNotMatch(html(state), /data-/);
});
