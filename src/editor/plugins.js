// The editor's plugins: keys, typing shortcuts, placeholder, inline feedback, slash menu and
// live editing. buildPlugins() puts them together for one editor.
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, chainCommands, createParagraphNear, exitCode, liftEmptyBlock, newlineInCode } from 'prosemirror-commands';
import { history, undo as pmUndo, redo as pmRedo } from 'prosemirror-history';
import { inputRules, textblockTypeInputRule, wrappingInputRule, InputRule } from 'prosemirror-inputrules';
import { splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { columnResizing, tableEditing, goToNextCell } from 'prosemirror-tables';
import { ySyncPlugin, yCursorPlugin, yUndoPlugin, undoCommand as yUndo, redoCommand as yRedo } from 'y-prosemirror';
import { resolveAnchor, textIndex } from '../feedback/anchors.js';
import { backspaceSettings, changeIndent, setHeading, splitKeepingSettings, togglePageBreak, toggleList, toggleMark, toggleBlockquote, setCodeBlock } from './commands.js';
import { findPlugin } from './find.js';
import { deleteInside, refsPlugin } from './refs.js';
import { slashQuery } from './slash.js';

// ---- Undo / redo: Yjs keeps each person's own history under live editing ----

export function undoCommand(live) {
  return live ? yUndo : pmUndo;
}
export function redoCommand(live) {
  return live ? yRedo : pmRedo;
}

// ---- Keys ----

export function buildKeymap(schema, live) {
  const { nodes, marks } = schema;
  const undo = undoCommand(live);
  const redo = redoCommand(live);
  const hardBreak = chainCommands(exitCode, (state, dispatch) => {
    if (dispatch) dispatch(state.tr.replaceSelectionWith(nodes.hardBreak.create()).scrollIntoView());
    return true;
  });
  return {
    'Mod-z': undo,
    'Mod-y': redo,
    'Mod-Shift-z': redo,
    'Mod-b': toggleMark(marks.bold),
    'Mod-i': toggleMark(marks.italic),
    'Mod-u': toggleMark(marks.underline),
    'Mod-Shift-x': toggleMark(marks.strike),
    'Mod-e': toggleMark(marks.code),
    'Mod-Alt-0': setHeading(0),
    'Mod-Alt-1': setHeading(1),
    'Mod-Alt-2': setHeading(2),
    'Mod-Alt-3': setHeading(3),
    'Mod-Shift-7': toggleList('orderedList'),
    'Mod-Shift-8': toggleList('bulletList'),
    'Mod-Shift-9': toggleList('taskList'),
    'Mod-Shift-b': toggleBlockquote,
    'Mod-Alt-c': setCodeBlock,
    'Shift-Enter': hardBreak,
    'Mod-Enter': hardBreak,
    Enter: chainCommands(splitListItem(nodes.listItem), splitListItem(nodes.taskItem), newlineInCode, createParagraphNear, liftEmptyBlock, splitKeepingSettings),
    Backspace: chainCommands(deleteInside(-1), backspaceSettings),
    Delete: deleteInside(1),
    'Mod-]': changeIndent(1),
    'Mod-[': changeIndent(-1),
    'Mod-Shift-Enter': togglePageBreak,
    Tab: chainCommands(goToNextCell(1), sinkListItem(nodes.listItem), sinkListItem(nodes.taskItem)),
    'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.listItem), liftListItem(nodes.taskItem)),
  };
}

// ---- Typing shortcuts: "# " heading, "- " list, "[] " checklist, "> " quote, "```", "---" ----

function buildInputRules(schema) {
  const { nodes } = schema;
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,3})\s$/, nodes.heading, (match) => ({ level: match[1].length })),
      wrappingInputRule(/^\s*([-+*])\s$/, nodes.bulletList),
      wrappingInputRule(
        /^(\d+)\.\s$/,
        nodes.orderedList,
        (match) => ({ start: Number(match[1]) }),
        (match, node) => node.childCount + node.attrs.start === Number(match[1])
      ),
      wrappingInputRule(/^\s*\[( |x)?\]\s$/i, nodes.taskList),
      wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
      textblockTypeInputRule(/^```$/, nodes.codeBlock),
      new InputRule(/^(?:---|___)$/, (state, _match, start, end) => {
        const $start = state.doc.resolve(start);
        if ($start.parent.type.name !== 'paragraph') return null;
        return state.tr.replaceRangeWith($start.before(), end, nodes.horizontalRule.create());
      }),
    ],
  });
}

// ---- Placeholder on an empty document ----

function placeholderPlugin(text) {
  return new Plugin({
    props: {
      decorations(state) {
        if (!text) return null;
        const { doc } = state;
        if (doc.childCount !== 1 || !doc.firstChild.isTextblock || doc.firstChild.content.size) return null;
        return DecorationSet.create(doc, [Decoration.node(0, doc.firstChild.nodeSize, { class: 'is-editor-empty', 'data-placeholder': text })]);
      },
    },
  });
}

// ---- Captions: shown under the picture; numbers are given when the document is put together ----

function captionPlugin() {
  return new Plugin({
    props: {
      decorations({ doc }) {
        const list = [];
        doc.descendants((node, pos) => {
          if (node.type.name === 'image' && node.attrs.caption) {
            list.push(
              Decoration.widget(
                pos + node.nodeSize,
                () => {
                  const el = document.createElement('div');
                  el.className = 'pe-caption';
                  el.textContent = `Figure #. ${node.attrs.caption}`;
                  return el;
                },
                { side: -1, key: `caption-${node.attrs.caption}` }
              )
            );
          }
          return !node.isTextblock;
        });
        return DecorationSet.create(doc, list);
      },
    },
  });
}

// ---- Inline feedback (step 4.6): highlight the text each lecturer comment points at ----

export const feedbackKey = new PluginKey('inlineFeedback');

function anchoredDecorations(doc, items, attrsOf) {
  if (!items?.length) return DecorationSet.empty;
  const index = textIndex(doc);
  const decorations = [];
  for (const item of items) {
    const found = resolveAnchor(index.text, item.quote);
    const range = found && index.toPositions(found.start, found.end);
    if (!range) continue;
    decorations.push(Decoration.inline(range.from, range.to, attrsOf(item)));
  }
  return DecorationSet.create(doc, decorations);
}

function anchoredPlugin(key, attrsOf) {
  return new Plugin({
    key,
    state: {
      init: () => ({ items: [], decorations: DecorationSet.empty }),
      apply(tr, value, _old, newState) {
        const items = tr.getMeta(key);
        if (items) return { items, decorations: anchoredDecorations(newState.doc, items, attrsOf) };
        if (tr.docChanged) return { items: value.items, decorations: anchoredDecorations(newState.doc, value.items, attrsOf) };
        return value;
      },
    },
    props: { decorations: (state) => key.getState(state).decorations },
  });
}

export const feedbackPlugin = () =>
  anchoredPlugin(feedbackKey, (item) => ({
    class: 'inline-feedback',
    title: `${item.lecturerName || 'Lecturer'}: ${item.comment}`,
    'data-feedback-id': item.id,
  }));

// ---- Students' comments (PEER-50): the words an open thread is about ----

export const commentsKey = new PluginKey('comments');

const commentsPlugin = () =>
  anchoredPlugin(commentsKey, (item) => ({
    class: `pe-comment-mark${item.active ? ' is-active' : ''}`,
    title: `${item.byName || 'Member'}: ${item.text}`,
    'data-comment-id': item.id,
  }));

export function setCommentsTr(state, items) {
  return state.tr.setMeta(commentsKey, items || []).setMeta('addToHistory', false);
}

/** Transaction that shows these comments: view.dispatch(setFeedbackTr(state, items)). */
export function setFeedbackTr(state, items) {
  return state.tr.setMeta(feedbackKey, items || []).setMeta('addToHistory', false);
}

// ---- Slash menu: typing "/" opens a list of blocks to insert ----

export const slashKey = new PluginKey('slashMenu');

/**
 * Plugin state: { active, from, to, query } while the cursor sits right after a "/" command.
 * Escape closes it until the "/" is typed again. `keys.current(event)` is set by the React
 * menu and returns true when it used the key (arrows, Enter, Escape).
 */
export function slashPlugin(keys) {
  return new Plugin({
    key: slashKey,
    state: {
      init: () => ({ active: false, dismissedAt: null }),
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(slashKey);
        const q = slashQuery(state);
        const dismissedAt = meta?.dismiss ? q?.from ?? null : q && prev.dismissedAt === q.from ? prev.dismissedAt : null;
        if (!q || dismissedAt === q.from) return { active: false, dismissedAt };
        return { active: true, ...q, dismissedAt };
      },
    },
    props: {
      handleKeyDown(view, event) {
        const st = slashKey.getState(view.state);
        if (!st?.active) return false;
        if (event.key === 'Escape') {
          view.dispatch(view.state.tr.setMeta(slashKey, { dismiss: true }));
          return true;
        }
        return keys.current ? keys.current(event) === true : false;
      },
    },
  });
}

// ---- Live editing (y-prosemirror) ----

function collabPlugins({ fragment, awareness }) {
  const list = [ySyncPlugin(fragment), yUndoPlugin()];
  if (awareness) {
    list.push(
      yCursorPlugin(awareness, {
        cursorBuilder: (user) => {
          const cursor = document.createElement('span');
          cursor.className = 'pe-remote-cursor';
          cursor.style.borderColor = user.color;
          const label = document.createElement('span');
          label.className = 'pe-remote-cursor-label';
          label.style.backgroundColor = user.color;
          label.textContent = user.name || 'Member';
          cursor.appendChild(label);
          return cursor;
        },
        selectionBuilder: (user) => ({ style: `background-color: ${user.color}33`, class: 'pe-remote-selection' }),
      })
    );
  }
  return list;
}

/**
 * Every plugin for one editor.
 *   live: { fragment, awareness } under live editing, or null (then local undo history)
 */
export function buildPlugins(schema, { live = null, placeholder = '', slashKeys = { current: null }, onOpenRef } = {}) {
  return [
    ...(live ? collabPlugins(live) : [history()]),
    buildInputRules(schema),
    slashPlugin(slashKeys),
    keymap(buildKeymap(schema, !!live)),
    keymap(baseKeymap),
    dropCursor({ color: 'var(--pl-primary, #1d9e75)', width: 2 }),
    gapCursor(),
    columnResizing(),
    tableEditing(),
    placeholderPlugin(placeholder),
    feedbackPlugin(),
    commentsPlugin(),
    captionPlugin(),
    refsPlugin(onOpenRef),
    findPlugin(),
  ];
}
