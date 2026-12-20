// PEER-71: the "?" in the dashboard header. One menu with every tour that fits where the person is:
// a tour of the screen that is open, the lecturer's marking tour, the practice page and the
// welcome tour again. Only items with something behind them are shown.
import React, { useEffect, useId, useRef, useState } from 'react';
import '../notifications/notifications.css';
import './onboarding.css';

/** items: [{ id, label, hint, run }] */
export default function HelpMenu({ items, darkMode = false }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const first = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    first.current?.focus();
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!items.length) return null;

  const onKey = (e) => {
    const list = [...(wrap.current?.querySelectorAll('[role="menuitem"]') || [])];
    const at = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <span className="nb ob-help" ref={wrap} data-theme={darkMode ? 'dark' : 'light'}>
      <button
        ref={button}
        type="button"
        className="nb-bell ob-help-btn"
        data-tour="header-help"
        aria-label="Help and tours"
        title="Help and tours"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </button>
      {open && (
        <div id={menuId} className="ob-root ob-help-menu" data-theme={darkMode ? 'dark' : 'light'} role="menu" aria-label="Help and tours" onKeyDown={onKey}>
          <p className="ob-help-title" aria-hidden="true">Help and tours</p>
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={i === 0 ? first : undefined}
              type="button"
              role="menuitem"
              className="ob-help-item"
              onClick={() => { setOpen(false); item.run(); }}
            >
              <span className="ob-help-label">{item.label}</span>
              {item.hint && <span className="ob-help-hint">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
