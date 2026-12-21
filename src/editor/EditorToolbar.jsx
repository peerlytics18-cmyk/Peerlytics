// The document toolbar (PEER-31). Every button runs a real command from commands.js; a
// button that can't act right now is disabled, never a dead control.
import React, { useEffect, useRef, useState } from 'react';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, toggleHeaderRow } from 'prosemirror-tables';
import {
  alignmentAt,
  blockActive,
  changeIndent,
  currentBlock,
  inTable,
  insertHorizontalRule,
  insertTable,
  linkRange,
  markActive,
  markAttrs,
  parentList,
  selectedImage,
  setFontFamily,
  setFontSize,
  setHeading,
  setImage,
  setLineHeight,
  setMarker,
  setSpace,
  setTextAlign,
  setTextColor,
  toggleBlockquote,
  toggleList,
  toggleMark,
  togglePageBreak,
} from './commands.js';
import { FONT_FAMILIES, IMAGE_WIDTHS, MAX_CAPTION, LINE_HEIGHTS, SPACES } from './blockStyle.js';
import { FONT_SIZES } from './schema.js';
import { citeAt } from './refs.js';
import { redoCommand, undoCommand } from './plugins.js';
import { Icon } from './icons.jsx';
import EditorMenus from './EditorMenus';

export const TEXT_COLORS = ['#202124', '#5f6368', '#c5221f', '#e37400', '#188038', '#1a73e8', '#7b1fa2', '#0f6e56'];
export const MARKER_COLORS = ['#fff59d', '#c8e6c9', '#bbdefb', '#f8bbd0', '#ffe0b2', '#e1bee7'];

function Btn({ label, icon, active, disabled, onRun, shortcut, why, tour, children }) {
  return (
    <button
      type="button"
      data-tour={tour}
      className={`pe-btn${active ? ' is-active' : ''}`}
      disabled={disabled}
      aria-pressed={active === undefined ? undefined : !!active}
      title={why || (shortcut ? `${label} (${shortcut})` : label)}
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

const LINE_LABEL = { 1: 'Single', 1.15: '1.15', 1.5: '1.5', 2: 'Double' };

/** Line spacing and the space around paragraphs. */
function Spacing({ attrs, disabled, onRun }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close, true);
    };
  }, [open]);
  const row = (id, label, value, options, onPick) => (
    <span className="pe-space-row">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="pe-select" value={value ?? ''} onChange={(e) => onPick(e.target.value === '' ? null : e.target.value)}>
        <option value="">Normal</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
  const spaces = SPACES.map((s) => [s, s === 0 ? 'None' : `${s} pt`]);
  const number = (v) => (v === null ? null : Number(v));
  return (
    <span className="pe-pop" ref={ref}>
      <button type="button" className="pe-btn" disabled={disabled} title="Line and paragraph spacing" aria-label="Line and paragraph spacing" aria-haspopup="dialog" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((v) => !v)}>
        <Icon name="spacing" />
      </button>
      {open && (
        <span className="pe-pop-panel pe-space" role="dialog" aria-label="Line and paragraph spacing">
          {row('pe-line', 'Line spacing', attrs.lineHeight, LINE_HEIGHTS.map((v) => [v, LINE_LABEL[v]]), (v) => onRun(setLineHeight(v)))}
          {row('pe-before', 'Space before', attrs.spaceBefore, spaces, (v) => onRun(setSpace('spaceBefore', number(v))))}
          {row('pe-after', 'Space after', attrs.spaceAfter, spaces, (v) => onRun(setSpace('spaceAfter', number(v))))}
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

/** The caption of the selected picture. The number is added when the document is put together. */
export function CaptionForm({ initial, onApply, onClose }) {
  const [text, setText] = useState(initial || '');
  return (
    <form className="pe-link-form" onSubmit={(e) => { e.preventDefault(); onApply(text); }}>
      <label htmlFor="pe-caption-input">Figure #.</label>
      <input id="pe-caption-input" autoFocus value={text} maxLength={MAX_CAPTION} placeholder="What the picture shows" aria-label="Caption" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} />
      <button type="submit" className="pe-text-btn primary">Save caption</button>
      <button type="button" className="pe-text-btn" onClick={onClose}>Cancel</button>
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
 * onPageSetup(): opens paper, margins, header and footer; left out where it can't be saved.
 */
export default function EditorToolbar({ editor, disabled, onPickImage, onLink, onPageSetup, onCaption, onRef, onFind, onOutline, outlineOpen, onShortcuts, tourActive = false, fileActions = [], onSections, sectionsOpen, documentLayout = false }) {
  // PEER-55: on a phone only the main tools show; "More" opens the rest (editor.css).
  const [more, setMore] = useState(false);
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
  const image = selectedImage(state);
  const action = (label, cmd, shortcut) => ({ label, shortcut, disabled: !can(cmd), run: run(cmd) });
  const groups = [
    { label: 'File', items: [...fileActions, ...(onPageSetup ? [{ label: 'Page setup', disabled, run: onPageSetup }] : [])] },
    { label: 'Edit', items: [action('Undo', undoCommand(live), 'Ctrl+Z'), action('Redo', redoCommand(live), 'Ctrl+Y'), { label: 'Find and replace', run: onFind, shortcut: 'Ctrl+F' }] },
    { label: 'Insert', items: [
      { label: 'Link', run: onLink, disabled: disabled || isCode },
      { label: 'Picture', run: onPickImage, disabled: disabled || isCode || !onPickImage },
      action('Table', insertTable(3, 3)),
      ...(onRef ? [{ label: 'Citation', run: () => onRef('cite'), disabled: disabled || isCode }, { label: 'Footnote', run: () => onRef('fn'), disabled: disabled || isCode }, { label: 'Equation', run: () => onRef('eq'), disabled: disabled || isCode }] : []),
      action('Divider', insertHorizontalRule), action('Page break', togglePageBreak),
    ] },
    { label: 'Format', items: [
      action('Bold', toggleMark(marks.bold), 'Ctrl+B'), action('Italic', toggleMark(marks.italic), 'Ctrl+I'), action('Underline', toggleMark(marks.underline), 'Ctrl+U'),
      action('Normal text', setHeading(0)), action('Heading 1', setHeading(1)), action('Heading 2', setHeading(2)),
      action('Align left', setTextAlign('left')), action('Align center', setTextAlign('center')),
      action('Bulleted list', toggleList('bulletList')), action('Numbered list', toggleList('orderedList')),
    ] },
  ];

  return (
    <>
    {documentLayout && <EditorMenus groups={groups} />}
    <div className={`pe-toolbar${more || tourActive ? ' is-more-open' : ''}`} role="toolbar" aria-label="Formatting">
      {onSections && <button type="button" className={`pe-btn${sectionsOpen ? ' is-active' : ''}`} title="Sections" aria-label="Sections" aria-pressed={sectionsOpen} onMouseDown={(e) => e.preventDefault()} onClick={onSections}><Icon name="header" /></button>}
      <Btn label="Document outline" icon="outline" active={outlineOpen} onRun={onOutline} />
      <Btn label="Undo" icon="undo" shortcut="Ctrl+Z" disabled={!can(undoCommand(live))} onRun={run(undoCommand(live))} />
      <Btn label="Redo" icon="redo" shortcut="Ctrl+Y" disabled={!can(redoCommand(live))} onRun={run(redoCommand(live))} />
      <Divider />
      <label className="pe-sr" htmlFor="pe-style">
        Text style
      </label>
      <select
        id="pe-style"
        data-tour="tb-style"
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
      <span className="pe-mobile-secondary">
      <label className="pe-sr" htmlFor="pe-font">
        Font
      </label>
      <select
        id="pe-font"
        className="pe-select pe-select-font"
        value={textStyle.fontFamily || ''}
        disabled={disabled || isCode}
        onChange={(e) => {
          setFontFamily(e.target.value || null)(view.state, view.dispatch);
          view.focus();
        }}
      >
        <option value="">Font</option>
        {FONT_FAMILIES.map((f) => (
          <option key={f.name} value={f.name} style={{ fontFamily: `"${f.name}", ${f.generic}` }}>
            {f.name}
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
      </span>
      <Divider />
      <Btn tour="tb-bold" label="Bold" icon="bold" shortcut="Ctrl+B" active={markActive(state, marks.bold)} disabled={!can(toggleMark(marks.bold))} onRun={run(toggleMark(marks.bold))} />
      <Btn label="Italic" icon="italic" shortcut="Ctrl+I" active={markActive(state, marks.italic)} disabled={!can(toggleMark(marks.italic))} onRun={run(toggleMark(marks.italic))} />
      <Btn label="Underline" icon="underline" shortcut="Ctrl+U" active={markActive(state, marks.underline)} disabled={!can(toggleMark(marks.underline))} onRun={run(toggleMark(marks.underline))} />
      <span className="pe-more">
      <Btn label="Strikethrough" icon="strike" shortcut="Ctrl+Shift+X" active={markActive(state, marks.strike)} disabled={!can(toggleMark(marks.strike))} onRun={run(toggleMark(marks.strike))} />
      </span>
      <span className="pe-mobile-secondary">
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
      </span>
      <span className="pe-more">
      <Spacing attrs={block.attrs} disabled={!can(setLineHeight(null))} onRun={(cmd) => cmd(view.state, view.dispatch)} />
      <Btn label="Less indent" icon="outdent" shortcut="Ctrl+[" disabled={!can(changeIndent(-1))} onRun={run(changeIndent(-1))} />
      <Btn label="More indent" icon="indent" shortcut="Ctrl+]" disabled={!can(changeIndent(1))} onRun={run(changeIndent(1))} />
      <Divider />
      </span>
      <span className="pe-mobile-secondary">
      <Btn tour="tb-lists" label="Bulleted list" icon="bullets" shortcut="Ctrl+Shift+8" active={list === 'bulletList'} disabled={!can(toggleList('bulletList'))} onRun={run(toggleList('bulletList'))} />
      <Btn label="Numbered list" icon="numbers" shortcut="Ctrl+Shift+7" active={list === 'orderedList'} disabled={!can(toggleList('orderedList'))} onRun={run(toggleList('orderedList'))} />
      <span className="pe-more">
      <Btn label="Checklist" icon="checklist" shortcut="Ctrl+Shift+9" active={list === 'taskList'} disabled={!can(toggleList('taskList'))} onRun={run(toggleList('taskList'))} />
      <Btn label="Quote" icon="quote" shortcut="Ctrl+Shift+B" disabled={!can(toggleBlockquote)} onRun={run(toggleBlockquote)} />
      </span>
      <Divider />
      <Btn tour="tb-link" label="Link" icon="link" shortcut="Ctrl+K" active={!!linkRange(state) || markActive(state, marks.link)} disabled={disabled || isCode} onRun={onLink} />
      <Btn label="Insert picture" icon="image" disabled={disabled || isCode || !onPickImage} onRun={onPickImage} />
      <Btn tour="tb-find" label="Find and replace" icon="find" shortcut="Ctrl+F" onRun={onFind} />
      </span>
      <span className="pe-more">
      <Btn tour="tb-cite" label="Cite a source" icon="cite" active={!!citeAt(state)} disabled={disabled || isCode || !onRef} onRun={() => onRef('cite')} />
      <Btn label="Footnote" icon="footnote" disabled={disabled || isCode || !onRef} onRun={() => onRef('fn')} />
      <Btn label="Equation" icon="equation" disabled={disabled || isCode || !onRef} onRun={() => onRef('eq')} />
      <Btn tour="tb-table" label="Insert table" icon="table" disabled={!can(insertTable(3, 3))} onRun={run(insertTable(3, 3))} />
      <Btn label="Divider line" icon="divider" disabled={!can(insertHorizontalRule)} onRun={run(insertHorizontalRule)} />
      <Btn label="Start on a new page" why={can(togglePageBreak) ? undefined : 'Start on a new page: not inside a list, table or quote'} icon="pageBreak" shortcut="Ctrl+Shift+Enter" active={!!block.attrs.pageBreak} disabled={!can(togglePageBreak)} onRun={run(togglePageBreak)} />
      {onShortcuts && <Btn tour="tb-shortcuts" label="Keyboard shortcuts" icon="keyboard" shortcut="Ctrl+/" onRun={onShortcuts} />}
      {onPageSetup && (
        <Btn tour="tb-pagesetup" label="Page setup" why="Page setup: paper, margins, header, footer, page numbers, cover and contents" icon="pageSetup" disabled={disabled} onRun={onPageSetup} />
      )}
      </span>
      <button
        type="button"
        className="pe-btn pe-btn-wide pe-more-toggle"
        aria-expanded={more || tourActive}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setMore((v) => !v)}
      >
        {more || tourActive ? 'Fewer tools' : 'More tools'}
      </button>
      {image && !disabled && (
        <span className="pe-table-tools" role="group" aria-label="Picture">
          <Divider />
          <label className="pe-sr" htmlFor="pe-image-width">Picture width</label>
          <select id="pe-image-width" className="pe-select" value={image.attrs.width ?? 100} onChange={(e) => { setImage({ width: Number(e.target.value) })(view.state, view.dispatch); view.focus(); }}>
            {IMAGE_WIDTHS.map((w) => <option key={w} value={w}>{w === 100 ? 'Full size' : `${w}% wide`}</option>)}
          </select>
          {['left', 'center', 'right'].map((a) => (
            <Btn key={a} label={`Picture ${a === 'center' ? 'in the centre' : `on the ${a}`}`} icon={`align-${a}`} active={(image.attrs.align || 'center') === a} onRun={run(setImage({ align: a }))} />
          ))}
          <button type="button" className="pe-btn pe-btn-wide" onMouseDown={(e) => e.preventDefault()} onClick={onCaption}>{image.attrs.caption ? 'Edit caption' : 'Add caption'}</button>
        </span>
      )}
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
    </>
  );
}
