import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { EditorState, TextSelection } from 'prosemirror-state';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import * as Y from 'yjs';
import { schema, safeColor, safeFontSize, safeHref, safeImageSrc } from './schema.js';
import { docToText, fragmentToHtml, htmlToDoc, isDocEmpty } from './html.js';
import {
  applyFlags,
  insertImage,
  insertTable,
  linkRange,
  markActive,
  markAttrs,
  parentList,
  setFontSize,
  setHeading,
  setLink,
  setMarker,
  setTextAlign,
  setTextColor,
  toggleList,
  toggleMark,
  toggleTaskItem,
} from './commands.js';
import { backspaceSettings, changeIndent, setFontFamily, setLineHeight, setSpace, splitKeepingSettings, togglePageBreak } from './commands.js';
import { filterSlashItems, runSlashItem, slashQuery } from './slash.js';
import { buildPlugins, undoCommand } from './plugins.js';
import { imageBytes, imageFitError, MAX_IMAGE_BYTES, MAX_IMAGES_BYTES } from './images.js';

const window = new Window();
const dom = window.document;
const parse = (html) => htmlToDoc(html, { dom });
// happy-dom writes style attributes back with a trailing ';' (browsers keep them as set).
const html = (doc) => fragmentToHtml(doc, { dom }).replace(/;"/g, '"');
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** An editor state around `content`, cursor at `pos` (or selecting from..to). */
function stateOf(content, { from = 1, to = from, plugins = [] } = {}) {
  const doc = typeof content === 'string' ? parse(content) : content;
  const state = EditorState.create({ schema, doc, plugins });
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

/** Run a command and return the new state (fails the test if it refused). */
function run(state, cmd) {
  let next = state;
  const ok = cmd(state, (tr) => {
    next = state.apply(tr);
  });
  assert.equal(ok, true, 'command should apply');
  return next;
}

// ---- HTML written by the old TipTap editor still loads ----

test('old TipTap HTML round-trips unchanged', () => {
  const old =
    '<h1 style="text-align: center">Title</h1><p>Some <strong>bold</strong>, <em>italic</em>, <u>under</u> and <s>gone</s>.</p>' +
    '<ul><li><p>one</p></li><li><p>two</p></li></ul><ol start="3"><li><p>three</p></li></ol>' +
    '<blockquote><p>quoted</p></blockquote><pre><code>x = 1</code></pre><hr>' +
    '<p>A <a href="https://example.org" target="_blank" rel="noopener noreferrer nofollow">link</a><br>next line</p>';
  assert.equal(html(parse(old)), old);
});

test('TipTap checklists (label + div) load as checklist items', () => {
  const doc = parse(
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Done</p></div></li>' +
      '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>To do</p></div></li></ul>'
  );
  const list = doc.firstChild;
  assert.equal(list.type.name, 'taskList');
  assert.deepEqual(list.content.content.map((i) => [i.attrs.checked, i.textContent]), [[true, 'Done'], [false, 'To do']]);
  assert.equal(
    html(doc),
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Done</p></li><li data-type="taskItem" data-checked="false"><p>To do</p></li></ul>'
  );
});

test('analysis flag marks keep their old HTML attributes; the highlighter is separate', () => {
  const doc = parse('<p><mark data-type="ai-generated" data-reason="AI" data-id="f1">flagged</mark> and <mark data-color="#c8e6c9">pen</mark></p>');
  const [flagged, , pen] = doc.firstChild.content.content;
  assert.equal(flagged.marks[0].type.name, 'highlight');
  assert.deepEqual({ ...flagged.marks[0].attrs }, { type: 'ai-generated', reason: 'AI', id: 'f1' });
  assert.equal(pen.marks[0].type.name, 'marker');
  assert.equal(pen.marks[0].attrs.color, '#c8e6c9');
  assert.match(html(doc), /<mark data-type="ai-generated" data-reason="AI" data-id="f1"/);
});

test('Google Docs paste: <b style="font-weight:normal"> is not bold, px sizes snap to points', () => {
  const doc = parse('<b style="font-weight:normal"><p><span style="font-size:16px;color:#ff0000">Red</span></p></b>');
  const text = doc.firstChild.firstChild;
  assert.equal(text.marks.some((m) => m.type.name === 'bold'), false);
  assert.deepEqual({ ...text.marks.find((m) => m.type.name === 'textStyle').attrs }, { color: '#ff0000', fontSize: '12pt', fontFamily: null });
});

test('unsafe links, colours and pictures are dropped while reading HTML', () => {
  const doc = parse(
    '<p><a href="javascript:alert(1)">x</a><span style="color: expression(alert(1))">y</span></p>' +
      `<img src="https://tracker.example/p.gif"><img src="${PNG}" alt="Chart">`
  );
  assert.equal(doc.firstChild.firstChild.marks.length, 0);
  assert.equal(doc.childCount, 2);
  assert.equal(doc.lastChild.type.name, 'image');
  assert.equal(doc.lastChild.attrs.src, PNG);
});

test('value checks', () => {
  assert.equal(safeColor('#1a73e8'), '#1a73e8');
  assert.equal(safeColor('rgb(1, 2, 3)'), 'rgb(1, 2, 3)');
  assert.equal(safeColor('red; background:url(x)'), null);
  assert.equal(safeFontSize('14pt'), '14pt');
  assert.equal(safeFontSize('13px'), '10pt');
  assert.equal(safeFontSize('99em'), null);
  assert.equal(safeHref('example.org/page'), 'https://example.org/page');
  assert.equal(safeHref('mailto:a@b.bt'), 'mailto:a@b.bt');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeImageSrc(PNG), PNG);
  assert.equal(safeImageSrc('data:image/svg+xml;base64,AAAA'), null);
});

test('plain text matches the old getText(): blank line between blocks', () => {
  const doc = parse('<h2>Intro</h2><p>One<br>two</p><ul><li><p>item</p></li></ul>');
  assert.equal(docToText(doc), 'Intro\n\nOne\ntwo\n\nitem');
  assert.equal(isDocEmpty(parse('')), true);
  assert.equal(isDocEmpty(parse('<p>x</p>')), false);
});

// ---- Commands ----

test('bold toggles on a selection and reports active', () => {
  let state = stateOf('<p>hello world</p>', { from: 1, to: 6 });
  state = run(state, toggleMark(schema.marks.bold));
  assert.equal(markActive(state, schema.marks.bold), true);
  assert.equal(html(state.doc), '<p><strong>hello</strong> world</p>');
  state = run(state, toggleMark(schema.marks.bold));
  assert.equal(html(state.doc), '<p>hello world</p>');
});

test('headings keep the alignment, and the same heading again goes back to text', () => {
  let state = stateOf('<p style="text-align: center">Title</p>');
  state = run(state, setHeading(2));
  assert.equal(html(state.doc), '<h2 style="text-align: center">Title</h2>');
  state = run(state, setHeading(2));
  assert.equal(html(state.doc), '<p style="text-align: center">Title</p>');
});

test('alignment applies to every block in the selection; left is the default', () => {
  let state = stateOf('<p>a</p><p>b</p>', { from: 1, to: 5 });
  state = run(state, setTextAlign('right'));
  assert.equal(html(state.doc), '<p style="text-align: right">a</p><p style="text-align: right">b</p>');
  state = run(state, setTextAlign('left'));
  assert.equal(html(state.doc), '<p>a</p><p>b</p>');
});

test('lists turn on, switch kind and turn off', () => {
  let state = stateOf('<p>item</p>');
  state = run(state, toggleList('bulletList'));
  assert.equal(html(state.doc), '<ul><li><p>item</p></li></ul>');
  state = run(state, toggleList('orderedList'));
  assert.equal(html(state.doc), '<ol><li><p>item</p></li></ol>');
  state = run(state, toggleList('taskList'));
  assert.equal(parentList(state).node.type.name, 'taskList');
  state = run(state, toggleList('taskList'));
  assert.equal(html(state.doc), '<p>item</p>');
});

test('checklist items tick and untick', () => {
  let state = stateOf('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>x</p></li></ul>');
  state = run(state, toggleTaskItem(1));
  assert.equal(state.doc.firstChild.firstChild.attrs.checked, true);
  assert.equal(toggleTaskItem(0)(state), false);
});

test('colour and size combine in one span; removing one keeps the other', () => {
  let state = stateOf('<p>word</p>', { from: 1, to: 5 });
  state = run(state, setTextColor('#c5221f'));
  state = run(state, setFontSize('14pt'));
  assert.equal(html(state.doc), '<p><span style="color: #c5221f; font-size: 14pt">word</span></p>');
  state = run(state, setTextColor(null));
  assert.deepEqual({ ...markAttrs(state, schema.marks.textStyle) }, { color: null, fontSize: '14pt', fontFamily: null });
  state = run(state, setFontSize(null));
  assert.equal(html(state.doc), '<p>word</p>');
});

test('the highlighter pen sets and clears a colour', () => {
  let state = stateOf('<p>word</p>', { from: 1, to: 5 });
  state = run(state, setMarker('#bbdefb'));
  assert.equal(html(state.doc), '<p><mark data-color="#bbdefb" style="background-color: #bbdefb">word</mark></p>');
  state = run(state, setMarker(null));
  assert.equal(html(state.doc), '<p>word</p>');
});

test('links: only safe addresses, and the link under the cursor can be changed or removed', () => {
  let state = stateOf('<p>see this</p>', { from: 5, to: 9 });
  assert.equal(setLink('javascript:alert(1)')(state, () => {}), false);
  state = run(state, setLink('example.org'));
  assert.equal(html(state.doc), '<p>see <a href="https://example.org" target="_blank" rel="noopener noreferrer nofollow">this</a></p>');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 7)));
  assert.deepEqual(linkRange(state), { from: 5, to: 9, href: 'https://example.org' });
  state = run(state, setLink(''));
  assert.equal(html(state.doc), '<p>see this</p>');
});

test('a table gets a header row and room to type after it; not inside another table', () => {
  let state = stateOf('<p></p>');
  state = run(state, insertTable(2, 3));
  const table = state.doc.firstChild;
  assert.equal(table.type.name, 'table');
  assert.equal(table.childCount, 2);
  assert.equal(table.firstChild.firstChild.type.name, 'tableHeader');
  assert.equal(table.firstChild.childCount, 3);
  assert.equal(state.doc.lastChild.type.name, 'paragraph');
  // The cursor starts in the first header cell.
  assert.equal(state.selection.$from.parent.type.name, 'paragraph');
  assert.equal(state.selection.$from.node(-1).type.name, 'tableHeader');
  const inCell = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)));
  assert.equal(insertTable(2, 2)(inCell), false);
  assert.match(html(state.doc), /^<table><tbody><tr><th><p><\/p><\/th>/);
});

test('pictures: only inline data, within the size budget', () => {
  const state = stateOf('<p>x</p>');
  assert.equal(insertImage('https://example.org/a.png')(state), false);
  const next = run(state, insertImage(PNG, 'Chart'));
  assert.equal(imageBytes(next.doc), PNG.length);
  assert.equal(imageFitError(next.doc, 100), null);
  assert.match(imageFitError(next.doc, MAX_IMAGE_BYTES + 1), /too large/);
  const big = 'data:image/png;base64,' + 'A'.repeat(200 * 1024);
  let full = next;
  for (let i = 0; i < 2; i += 1) full = run(full, insertImage(big));
  assert.match(imageFitError(full.doc, MAX_IMAGES_BYTES - imageBytes(full.doc) + 1), /too large|no room/);
  assert.match(imageFitError(full.doc, 200 * 1024), /no room/);
});

test('analysis flags mark the right range on a read-only view', () => {
  const state = stateOf('<p>abcdef</p>');
  const next = state.apply(applyFlags(state, [{ startIndex: 2, endIndex: 4, highlight: 'red', reason: 'AI' }, { startIndex: 9, endIndex: 9 }]));
  assert.equal(html(next.doc), '<p>a<mark data-type="ai-generated" data-reason="AI" data-id="" class="pe-flag pe-flag-ai" title="AI-Generated: AI">bc</mark>def</p>');
});

test('undo restores the text without live editing', () => {
  let state = stateOf('<p>hi</p>', { plugins: buildPlugins(schema) });
  state = state.apply(state.tr.insertText('!', 3));
  assert.equal(state.doc.textContent, 'hi!');
  state = run(state, undoCommand(false));
  assert.equal(state.doc.textContent, 'hi');
});

// ---- Slash menu ----

test('"/" opens the menu at the start of a block or after a space only', () => {
  assert.deepEqual(slashQuery(stateOf('<p>/hea</p>', { from: 5 })), { from: 1, to: 5, query: 'hea' });
  assert.deepEqual(slashQuery(stateOf('<p>see /ta</p>', { from: 8 })), { from: 5, to: 8, query: 'ta' });
  assert.equal(slashQuery(stateOf('<p>and/or</p>', { from: 7 })), null);
  assert.equal(slashQuery(stateOf('<pre><code>/x</code></pre>', { from: 3 })), null);
});

test('slash items are filtered by label first, then keywords', () => {
  assert.deepEqual(filterSlashItems('head').map((i) => i.id), ['h1', 'h2', 'h3']);
  assert.equal(filterSlashItems('todo')[0].id, 'checklist');
  assert.equal(filterSlashItems('zzz').length, 0);
  assert.ok(filterSlashItems('').length > 10);
});

test('choosing a slash item removes the typed command and applies the block', () => {
  const view = { state: stateOf('<p>/h2</p>', { from: 4 }) };
  view.dispatch = (tr) => {
    view.state = view.state.apply(tr);
  };
  const item = filterSlashItems('heading 2')[0];
  assert.equal(runSlashItem(view, item, slashQuery(view.state)), true);
  assert.equal(html(view.state.doc), '<h2></h2>');
});

// ---- Live documents written by the old editor ----

test('a Yjs fragment written with the old node names opens in the new schema', () => {
  const ydoc = new Y.Doc();
  const fragment = ydoc.getXmlFragment('default');
  prosemirrorJSONToYXmlFragment(
    schema,
    {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2, textAlign: null }, content: [{ type: 'text', text: 'Method' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'step', marks: [{ type: 'bold' }] }] }] }] },
      ],
    },
    fragment
  );
  const names = fragment.toArray().map((el) => el.nodeName);
  assert.deepEqual(names, ['heading', 'bulletList']);
  const back = yXmlFragmentToProseMirrorRootNode(fragment, schema);
  assert.equal(html(back), '<h2>Method</h2><ul><li><p><strong>step</strong></p></li></ul>');
});

// ---- Fonts, spacing, indents and page breaks (PEER-47) ----

test('fonts join colour and size; a font that is not offered is dropped', () => {
  let state = stateOf('<p>hello</p>', { from: 1, to: 6 });
  state = run(run(state, setFontSize('12pt')), setFontFamily('Times New Roman'));
  const out = html(state.doc);
  assert.match(out, /font-size: 12pt; font-family: (&quot;|")Times New Roman(&quot;|"), serif/);
  assert.equal(parse(out).firstChild.firstChild.marks[0].attrs.fontFamily, 'Times New Roman');
  assert.equal(parse('<p><span style="font-family: Papyrus">x</span></p>').firstChild.firstChild.marks.length, 0);
  assert.equal(html(run(run(state, setFontFamily(null)), setFontSize(null)).doc), '<p>hello</p>');
});

test('paragraph settings are saved, read back and kept when it becomes a heading', () => {
  let state = stateOf('<p>hello</p>');
  for (const cmd of [setLineHeight('1.5'), setSpace('spaceBefore', 12), setSpace('spaceAfter', 0), changeIndent(1), changeIndent(1), togglePageBreak, setHeading(2)]) state = run(state, cmd);
  const out = html(state.doc);
  assert.equal(out, '<h2 style="line-height: 1.5; margin-top: 12pt; margin-bottom: 0pt; margin-left: 72pt" data-page-break="true">hello</h2>');
  assert.deepEqual(parse(out).firstChild.attrs, state.doc.firstChild.attrs);
});

test('values that are not offered never reach the page', () => {
  const node = schema.nodes.paragraph.create({ textAlign: 'left; background: url(https://evil.example)', lineHeight: '9', indent: 99, spaceAfter: '1pt; color: red' });
  assert.equal(html(schema.nodes.doc.create(null, node)), '<p></p>');
});

test('Enter keeps the spacing but not the page break; Backspace takes the break off, then the indent', () => {
  let state = stateOf('<p style="line-height: 2; margin-left: 36pt" data-page-break="true">ab</p>', { from: 3 });
  const next = run(state, splitKeepingSettings).doc;
  assert.deepEqual([next.child(0).attrs.pageBreak, next.child(1).attrs.pageBreak], [true, null]);
  assert.deepEqual([next.child(1).attrs.lineHeight, next.child(1).attrs.indent], ['2', 1]);
  state = stateOf(state.doc, { from: 1 });
  state = run(state, backspaceSettings);
  assert.deepEqual([state.doc.firstChild.attrs.pageBreak, state.doc.firstChild.attrs.indent], [null, 1]);
  state = run(state, backspaceSettings);
  assert.equal(state.doc.firstChild.attrs.indent, null);
  assert.equal(backspaceSettings(state), false);
});

test('a page break is not offered in lists and tables, and indenting a list item nests it', () => {
  const state = stateOf('<ul><li><p>one</p></li><li><p>two</p></li></ul>', { from: 10 });
  assert.equal(togglePageBreak(state), false);
  assert.equal(html(run(state, changeIndent(1)).doc), '<ul><li><p>one</p><ul><li><p>two</p></li></ul></li></ul>');
});
