// PEER-45: one dialog for every role: the settings screen, "are you sure?" boxes and the
// two-step code box. It is drawn at the end of <body>, so it looks the same over the dashboard,
// the admin screens and the sign-in page. Focus moves in and back, Tab stays inside, and Escape
// closes only the dialog on top.
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { NoticeIcon } from './Notice';
import './dialog.css';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const open = []; // the dialogs on screen, the top one last

export default function Dialog({ title, darkMode = false, onClose, children, footer, size = 'small', role = 'dialog', tone }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  const titleId = useId();
  useEffect(() => {
    const before = document.activeElement;
    (box.current?.querySelector('[data-autofocus]') || box.current?.querySelector(FOCUSABLE))?.focus();
    return () => before?.focus?.();
  }, []);

  // On the window, not the box: the focus can be lost when the button that had it goes away.
  useEffect(() => {
    const me = {};
    open.push(me);
    const onKeyDown = (e) => {
      if (open[open.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation(); // one Escape closes one dialog
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...box.current.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
      if (!items.length) return;
      const [first, last] = [items[0], items[items.length - 1]];
      const at = document.activeElement;
      const outside = !box.current.contains(at);
      if (outside || (e.shiftKey ? at === first : at === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      open.splice(open.indexOf(me), 1);
    };
  }, []);

  return createPortal(
    <div
      className="pd"
      data-theme={darkMode ? 'dark' : 'light'}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={box} className={`pd-box pd-${size}`} role={role} aria-modal="true" aria-labelledby={titleId} onKeyDown={(e) => e.stopPropagation()}>
        <div className="pd-head">
          <h2 id={titleId}>{tone && <span className="pd-tone-icon" data-tone={tone}><NoticeIcon type={tone} /></span>}{title}</h2>
          <button type="button" className="pd-x" onClick={onClose} aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="pd-body">{children}</div>
        {footer && <div className="pd-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** "Are you sure?" The safe button has the focus first. */
export function ConfirmDialog({ title, children, confirmLabel, cancelLabel = 'Cancel', danger = false, busy = false, darkMode, onConfirm, onClose }) {
  return (
    <Dialog
      title={title}
      darkMode={darkMode}
      role="alertdialog"
      tone={danger ? 'warning' : 'info'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pd-btn" data-autofocus onClick={onClose}>{cancelLabel}</button>
          <button type="button" className={`pd-btn ${danger ? 'is-danger' : 'is-main'}`} disabled={busy} onClick={onConfirm}>{confirmLabel}</button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
