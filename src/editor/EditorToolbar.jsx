// The document toolbar (PEER-31). Every button runs a real command from commands.js; a
// button that can't act right now is disabled, never a dead control.
import React, { useEffect, useRef, useState } from 'react';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, toggleHeaderRow } from 'prosemirror-tables';
import {
  alignmentAt,
  blockActive,
  currentBlock,
  inTable,
  insertHorizontalRule,
  insertTable,
  linkRange,
  markActive,
  markAttrs,
  parentList,
  setFontSize,
  setHeading,
  setMarker,
  setTextAlign,
  setTextColor,
  toggleBlockquote,
  toggleList,
  toggleMark,
} from './commands.js';
import { FONT_SIZES } from './schema.js';
import { redoCommand, undoCommand } from './plugins.js';
import { Icon } from './icons.jsx';

export const TEXT_COLORS = ['#202124', '#5f6368', '#c5221f', '#e37400', '#188038', '#1a73e8', '#7b1fa2', '#0f6e56'];
export const MARKER_COLORS = ['#fff59d', '#c8e6c9', '#bbdefb', '#f8bbd0', '#ffe0b2', '#e1bee7'];

function Btn({ label, icon, active, disabled, onRun, shortcut, children }) {
  return (
    <button
      type="button"
      className={`pe-btn${active ? ' is-active' : ''}`}
      disabled={disabled}
      aria-pressed={active === undefined ? undefined : !!active}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      // Keep the editor's selection: mousedown would otherwise move focus to the button.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onRun}
    >
      {icon ? <Icon name={icon} /> : children}
    </button>
  );
}

function Divider() {
  return <span className="pe-divider" aria-hidden="true" />;
}

/** A small pop-over of colour swatches with a "none" choice. */
function Swatches({ label, icon, colors, current, disabled, onPick, noneLabel }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <span className="pe-pop" ref={ref}>
      <button
        type="button"
        className="pe-btn pe-color-btn"
        disabled={disabled}
        title={label}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name={icon} />
        <span className="pe-color-bar" style={{ background: current || 'transparent' }} />
      </button>
      {open && (
        <span className="pe-pop-panel pe-swatches" role="menu" aria-label={label}>
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              role="menuitem"
              className={`pe-swatch${current === c ? ' is-active' : ''}`}
              style={{ background: c }}
              title={c}
              aria-label={c}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
            />
          ))}
          <button
            type="button"
            role="menuitem"
            className="pe-swatch-none"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
          >
            {noneLabel}
          </button>
        </span>
      )}
    </span>
  );
}

/** Asks for a link address in place, instead of window.prompt. */
export function LinkForm({ initial, onApply, onRemove, onClose }) {
  const [href, setHref] = useState(initial || '');
  const [error, setError] = useState('');
  return (
    <form
      className="pe-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!onApply(href)) setError('Use a web address (https://…) or an email (mailto:…).');
      }}
    >
      <label className="pe-sr" htmlFor="pe-link-input">
        Link address
      </label>
      <input
        id="pe-link-input"
        autoFocus
        type="text"
        inputMode="url"
        placeholder="https://example.org"
        value={href}
        onChange={(e) => {
          setHref(e.target.value);
          setError('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      />
      <button type="submit" className="pe-text-btn primary">
        Apply
      </button>
      {initial && (
        <button type="button" className="pe-text-btn" onClick={onRemove}>
          Remove
        </button>
      )}
      <button type="button" className="pe-text-btn" onClick={onClose}>
        Cancel
      </button>
      {error && (
        <span className="pe-link-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}

const STYLE_OPTIONS = [
  { value: '0', label: 'Normal text' },
  { value: '1', label: 'Heading 1' },
  { value: '2', label: 'Heading 2' },
  { value: '3', label: 'Heading 3' },
];

/**
 * editor: { view, state, live } (state is the latest, so the toolbar re-renders with it).
 * onPickImage(): opens the picture chooser. onLink(): opens the link form.
 */
export default function EditorToolbar({ editor, disabled, onPickImage, onLink }) {
  if (!editor?.view || !editor.state) return null;
  const { view, state, live } = editor;
  const { marks, nodes } = state.schema;
  const run = (cmd) => () => {
    cmd(view.state, view.dispatch, view);
    view.focus();
  };
  const can = (cmd) => !disabled && cmd(state);
  const block = currentBlock(state);
  const styleValue = block.type === nodes.heading ? String(block.attrs.level) : '0';
  const textStyle = markAttrs(state, marks.textStyle) || {};
  const marker = markAttrs(state, marks.marker);
  const list = parentList(state)?.node.type.name;
  const align = alignmentAt(state);
  const table = inTable(state);
  const isCode = blockActive(state, nodes.codeBlock);

  return (
    <div className="pe-toolbar" role="toolbar" aria-label="Formatting">
      <Btn label="Undo" icon="undo" shortcut="Ctrl+Z" disabled={!can(undoCommand(live))} onRun={run(undoCommand(live))} />
      <Btn label="Redo" icon="redo" shortcut="Ctrl+Y" disabled={!can(redoCommand(live))} onRun={run(redoCommand(live))} />
      <Divider />
      <label className="pe-sr" htmlFor="pe-style">
        Text style
      </label>
      <select
        id="pe-style"
        className="pe-select"
        value={styleValue}
        disabled={disabled || isCode}
        onChange={(e) => {
          setHeading(Number(e.target.value))(view.state, view.dispatch);
          view.focus();
        }}
      >
        {STYLE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <label className="pe-sr" htmlFor="pe-size">
        Font size
      </label>
      <select
        id="pe-size"
        className="pe-select pe-select-size"
        value={textStyle.fontSize || ''}
        disabled={disabled || isCode}
        onChange={(e) => {
          setFontSize(e.target.value || null)(view.state, view.dispatch);
          view.focus();
        }}
      >
        <option value="">Size</option>
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {parseFloat(s)}
          </option>
        ))}
      </select>
      <Divider />
      <Btn label="Bold" icon="bold" shortcut="Ctrl+B" active={markActive(state, marks.bold)} disabled={!can(toggleMark(marks.bold))} onRun={run(toggleMark(marks.bold))} />
      <Btn label="Italic" icon="italic" shortcut="Ctrl+I" active={markActive(state, marks.italic)} disabled={!can(toggleMark(marks.italic))} onRun={run(toggleMark(marks.italic))} />
      <Btn label="Underline" icon="underline" shortcut="Ctrl+U" active={markActive(state, marks.underline)} disabled={!can(toggleMark(marks.underline))} onRun={run(toggleMark(marks.underline))} />
      <Btn label="Strikethrough" icon="strike" shortcut="Ctrl+Shift+X" active={markActive(state, marks.strike)} disabled={!can(toggleMark(marks.strike))} onRun={run(toggleMark(marks.strike))} />
      <Swatches
        label="Text colour"
        icon="textColor"
        colors={TEXT_COLORS}
        current={textStyle.color}
        disabled={disabled || isCode}
        noneLabel="Default colour"
        onPick={(c) => {
          setTextColor(c)(view.state, view.dispatch);
          view.focus();
        }}
      />
      <Swatches
        label="Highlight colour"
        icon="marker"
        colors={MARKER_COLORS}
        current={marker?.color}
        disabled={disabled || isCode}
        noneLabel="No highlight"
        onPick={(c) => {
          setMarker(c)(view.state, view.dispatch);
          view.focus();
        }}
      />
      <Divider />
      {['left', 'center', 'right', 'justify'].map((a) => (
        <Btn
          key={a}
          label={`Align ${a}`}
          icon={`align-${a}`}
          active={align === a}
          disabled={!can(setTextAlign(a))}
          onRun={run(setTextAlign(a))}
        />
      ))}
      <Divider />
      <Btn label="Bulleted list" icon="bullets" shortcut="Ctrl+Shift+8" active={list === 'bulletList'} disabled={!can(toggleList('bulletList'))} onRun={run(toggleList('bulletList'))} />
      <Btn label="Numbered list" icon="numbers" shortcut="Ctrl+Shift+7" active={list === 'orderedList'} disabled={!can(toggleList('orderedList'))} onRun={run(toggleList('orderedList'))} />
      <Btn label="Checklist" icon="checklist" shortcut="Ctrl+Shift+9" active={list === 'taskList'} disabled={!can(toggleList('taskList'))} onRun={run(toggleList('taskList'))} />
      <Btn label="Quote" icon="quote" shortcut="Ctrl+Shift+B" disabled={!can(toggleBlockquote)} onRun={run(toggleBlockquote)} />
      <Divider />
      <Btn label="Link" icon="link" shortcut="Ctrl+K" active={!!linkRange(state) || markActive(state, marks.link)} disabled={disabled || isCode} onRun={onLink} />
      <Btn label="Insert table" icon="table" disabled={!can(insertTable(3, 3))} onRun={run(insertTable(3, 3))} />
      <Btn label="Insert picture" icon="image" disabled={disabled || isCode || !onPickImage} onRun={onPickImage} />
      <Btn label="Divider line" icon="divider" disabled={!can(insertHorizontalRule)} onRun={run(insertHorizontalRule)} />
      {table && (
        <span className="pe-table-tools" role="group" aria-label="Table">
          <Divider />
          <Btn label="Add row below" icon="rowAdd" disabled={!can(addRowAfter)} onRun={run(addRowAfter)} />
          <Btn label="Add column right" icon="colAdd" disabled={!can(addColumnAfter)} onRun={run(addColumnAfter)} />
          <Btn label="Delete row" icon="rowDelete" disabled={!can(deleteRow)} onRun={run(deleteRow)} />
          <Btn label="Delete column" icon="colDelete" disabled={!can(deleteColumn)} onRun={run(deleteColumn)} />
          <Btn label="Header row on or off" icon="header" disabled={!can(toggleHeaderRow)} onRun={run(toggleHeaderRow)} />
          <Btn label="Delete table" icon="tableDelete" disabled={!can(deleteTable)} onRun={run(deleteTable)} />
        </span>
      )}
    </div>
  );
}
