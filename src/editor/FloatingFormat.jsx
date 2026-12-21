import React, { useEffect, useLayoutEffect, useState } from 'react';
import { linkRange, markActive, toggleMark } from './commands.js';
import { Icon } from './icons.jsx';

/** Formatting for a text selection, kept above the selection while the page scrolls. */
export default function FloatingFormat({ view, state, onLink }) {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    if (!view || !state || state.selection.empty) { setPosition(null); return undefined; }
    const update = () => {
      if (!view.hasFocus() || view.state.selection.empty) { setPosition(null); return; }
      try {
        const { from, to } = view.state.selection;
        const start = view.coordsAtPos(from);
        const end = view.coordsAtPos(to);
        const canvas = view.dom.closest('.workspace-editor-canvas')?.getBoundingClientRect();
        if (!canvas || start.bottom < canvas.top || start.top > canvas.bottom) { setPosition(null); return; }
        const left = Math.max(8, Math.min(window.innerWidth - 180, (start.left + end.left) / 2 - 84));
        const top = start.top - 42 >= canvas.top ? start.top - 42 : start.bottom + 5;
        setPosition((old) => old?.left === left && old?.top === top ? old : { left, top });
      } catch { setPosition(null); }
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    view.dom.addEventListener('focus', update);
    const blur = () => setPosition(null);
    view.dom.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      view.dom.removeEventListener('focus', update);
      view.dom.removeEventListener('blur', blur);
    };
  }, [view, state]);
  if (!position || !view || !state || state.selection.empty) return null;
  const run = (mark) => {
    toggleMark(mark)(view.state, view.dispatch, view);
    view.focus();
  };
  const marks = state.schema.marks;
  return (
    <div className="pe-floating-format" role="toolbar" aria-label="Selection formatting" style={position}
      onMouseDown={(event) => event.preventDefault()}>
      {[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']].map(([key, label]) => (
        <button type="button" key={key} title={label} aria-label={label} aria-pressed={markActive(state, marks[key])} onClick={() => run(marks[key])}>
          <Icon name={key} />
        </button>
      ))}
      <button type="button" title="Link" aria-label="Link" aria-pressed={!!linkRange(state)} onClick={onLink}><Icon name="link" /></button>
    </div>
  );
}
