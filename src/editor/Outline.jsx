// The headings of the text on screen; click one to go there (PEER-48).
import React from 'react';
import { TextSelection } from 'prosemirror-state';

export function outlineOf(doc) {
  const out = [];
  doc.forEach((node, pos) => {
    if (node.type.name === 'heading' && node.textContent.trim()) out.push({ pos, level: node.attrs.level, text: node.textContent.trim() });
  });
  return out;
}

export default function Outline({ view, state, onClose }) {
  const items = outlineOf(state.doc);
  const go = (pos) => {
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 1))));
    view.nodeDOM(pos)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    view.focus();
  };
  return (
    <nav className="pe-outline" aria-label="Outline">
      <div className="pe-outline-head">
        <strong>Outline</strong>
        <button type="button" className="pe-text-btn" onClick={onClose} aria-label="Close outline">×</button>
      </div>
      {items.length ? (
        <ul>
          {items.map((h) => (
            <li key={h.pos} style={{ paddingLeft: (h.level - 1) * 14 }}>
              <button type="button" onClick={() => go(h.pos)}>{h.text}</button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Headings you add show up here.</p>
      )}
    </nav>
  );
}
