// The "/" menu: insert a heading, list, table, picture... where the cursor is.
import React, { useEffect, useState } from 'react';
import { filterSlashItems, runSlashItem } from './slash.js';
import { slashKey } from './plugins.js';

/**
 * view, state: the editor. keys: the ref the slash plugin asks about arrow keys and Enter.
 * container: the element the menu is positioned in. ctx: { pickImage }.
 */
export default function SlashMenu({ view, state, keys, container, ctx }) {
  const slash = state ? slashKey.getState(state) : null;
  const items = slash?.active ? filterSlashItems(slash.query) : [];
  const [index, setIndex] = useState(0);
  const query = slash?.active ? slash.query : null;

  useEffect(() => setIndex(0), [query]);

  const choose = (item) => {
    if (!view || !slash?.active) return;
    runSlashItem(view, item, { from: slash.from, to: slash.to }, ctx);
    view.focus();
  };

  useEffect(() => {
    if (!slash?.active) {
      keys.current = null;
      return undefined;
    }
    keys.current = (event) => {
      if (!items.length) return false;
      if (event.key === 'ArrowDown') {
        setIndex((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === 'ArrowUp') {
        setIndex((i) => (i - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        choose(items[Math.min(index, items.length - 1)]);
        return true;
      }
      return false;
    };
    return () => {
      keys.current = null;
    };
  });

  if (!slash?.active || !items.length || !view || !container) return null;

  let top;
  let left;
  try {
    const at = view.coordsAtPos(slash.from);
    const box = container.getBoundingClientRect();
    top = at.bottom - box.top + container.scrollTop + 4;
    left = Math.max(8, Math.min(at.left - box.left, box.width - 260));
  } catch {
    return null;
  }

  return (
    <div className="pe-slash" style={{ top, left }} role="listbox" aria-label="Insert block">
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={i === index}
          className={`pe-slash-item${i === index ? ' is-active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => setIndex(i)}
          onClick={() => choose(item)}
        >
          <span className="pe-slash-label">{item.label}</span>
          <span className="pe-slash-hint">{item.hint}</span>
        </button>
      ))}
    </div>
  );
}
