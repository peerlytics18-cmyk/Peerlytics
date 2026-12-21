import React, { useEffect, useRef, useState } from 'react';
import { menuIndex } from './menuNavigation.js';

/** A keyboard-operable menu for document actions. */
export default function EditorMenus({ groups }) {
  const [open, setOpen] = useState(null);
  const root = useRef(null);
  const buttons = useRef({});
  const items = useRef([]);
  useEffect(() => {
    if (open === null) return undefined;
    const dismiss = (event) => { if (!root.current?.contains(event.target)) setOpen(null); };
    document.addEventListener('pointerdown', dismiss);
    items.current.find((item) => item && !item.disabled)?.focus();
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  const close = (focus = true) => {
    setOpen(null);
    if (focus) buttons.current[open]?.focus();
  };
  const menuKey = (event) => {
    const available = items.current.filter((item) => item && !item.disabled);
    const at = available.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') close(false);
    else if (available.length && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      available[menuIndex(event.key, at, available.length)]?.focus();
    }
  };
  return (
    <nav className="pe-menus" aria-label="Document menus" ref={root}>
      {groups.filter((group) => group.items?.length).map((group) => (
        <div className="pe-menu-wrap" key={group.label}>
          <button type="button" ref={(el) => { buttons.current[group.label] = el; }}
            aria-haspopup="menu" aria-expanded={open === group.label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOpen(open === group.label ? null : group.label)}
            onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(group.label); } }}>
            {group.label}
          </button>
          {open === group.label && (
            <div className="pe-menu-list" role="menu" aria-label={group.label} onKeyDown={menuKey}>
              {group.items.map((item, index) => (
                <button type="button" role="menuitem" key={item.label} disabled={item.disabled}
                  ref={(el) => { items.current[index] = el; }} onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { close(false); item.run(); }}>
                  <span>{item.label}</span>{item.shortcut && <small>{item.shortcut}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
