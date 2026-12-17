// The page around the text (PEER-47): its size and margins as CSS variables, and the header and
// footer. The text is one long column on screen, so the number itself is shown as "#"; real
// numbers are worked out when the document is printed or opened in Word.
import React from 'react';
import { PLACES, hasSlots, headerFooterSlots, pageSize } from '../utils/pageSetup';

export function pageVars(setup) {
  const { w, h } = pageSize(setup);
  const { top, right, bottom, left } = setup.margins;
  return { '--pg-w': `${w}cm`, '--pg-h': `${h}cm`, '--pg-top': `${top}cm`, '--pg-right': `${right}cm`, '--pg-bottom': `${bottom}cm`, '--pg-left': `${left}cm` };
}

const label = (parts) => parts.map((p) => (typeof p === 'string' ? p : '#')).join('');

export function HeaderFooter({ setup, where, onEdit }) {
  const slots = headerFooterSlots(setup)[where];
  if (!hasSlots(slots)) return null;
  const content = PLACES.map((place) => <span key={place} className={`pe-hf-${place}`}>{label(slots[place])}</span>);
  const className = `pe-hf pe-hf-${where}`;
  const name = where === 'header' ? 'Header' : 'Footer';
  return onEdit ? (
    <button type="button" className={className} onClick={onEdit} title={`${name}: click to change it`} aria-label={`${name}: ${PLACES.map((p) => label(slots[p])).filter(Boolean).join(', ')}. Change it`}>
      {content}
    </button>
  ) : (
    <div className={className} aria-label={name}>{content}</div>
  );
}
