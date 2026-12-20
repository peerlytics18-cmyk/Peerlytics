// PEER-68: one "Download" button for the open document: Word, PDF or Print. PDF opens the
// browser's print window, so the first time a short card shows what to pick there.
import React, { useEffect, useId, useRef, useState } from 'react';
import { DOWNLOADS, pdfHelpSeen, rememberPdfHelp } from './exportDocument';

function Icon({ name }) {
  if (name === 'print') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" />
      </svg>
    );
  }
  return <span className={`pe-dl-badge pe-dl-badge-${name === 'W' ? 'word' : 'pdf'}`} aria-hidden="true">{name}</span>;
}

/**
 * busy: 'word' | 'pdf' | 'print' | null while one is being made. disabled: nothing to download
 * yet. onPick(id) does the work; the menu only asks.
 */
export default function DownloadMenu({ onPick, busy = null, disabled = false, align = 'right', dark = false }) {
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [dontShow, setDontShow] = useState(true);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const itemsRef = useRef([]);
  const menuId = useId();

  const close = (focusButton = true) => {
    setOpen(false);
    setHelp(false);
    if (focusButton) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) close(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open && !help) itemsRef.current[0]?.focus();
  }, [open, help]);

  const pick = (id) => {
    if (id === 'pdf' && !pdfHelpSeen()) {
      setHelp(true);
      return;
    }
    close();
    onPick(id);
  };

  const openPrintWindow = () => {
    if (dontShow) rememberPdfHelp();
    close();
    onPick('pdf');
  };

  const onMenuKey = (e) => {
    const items = itemsRef.current.filter(Boolean);
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
    else if (e.key === 'Tab') close(false);
  };

  const working = DOWNLOADS.find((d) => d.id === busy);

  return (
    <span className={`pe-dl${dark ? ' pe-dl-dark' : ''}`} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="pe-dl-button"
        data-tour="doc-download"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled || Boolean(busy)}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
        title="Download this document as Word or PDF, or print it"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" />
        </svg>
        <span>{working ? (busy === 'word' ? 'Making Word file…' : 'Opening print window…') : 'Download'}</span>
        <svg className="pe-dl-caret" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && !help && (
        <div id={menuId} className={`pe-dl-menu pe-dl-${align}`} role="menu" aria-label="Download" onKeyDown={onMenuKey}>
          {DOWNLOADS.map((d, i) => (
            <button
              key={d.id}
              ref={(el) => { itemsRef.current[i] = el; }}
              type="button"
              role="menuitem"
              className="pe-dl-item"
              data-download={d.id}
              onClick={() => pick(d.id)}
            >
              <Icon name={d.icon} />
              <span className="pe-dl-text">
                <span className="pe-dl-label">{d.label}</span>
                <span className="pe-dl-hint">{d.hint}</span>
              </span>
            </button>
          ))}
          <p className="pe-dl-foot">Downloads the whole document, every section in order, with your page setup.</p>
        </div>
      )}
      {open && help && (
        <div className={`pe-dl-menu pe-dl-help pe-dl-${align}`} role="dialog" aria-modal="false" aria-labelledby={`${menuId}-t`}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
          <p className="pe-dl-help-title" id={`${menuId}-t`}>Saving as PDF</p>
          <p className="pe-dl-help-lead">Your browser makes the PDF. A print window opens next:</p>
          <div className="pe-dl-mock" aria-hidden="true">
            <span className="pe-dl-mock-row"><span>Destination</span><span className="pe-dl-mock-pick">Save as PDF ▾</span></span>
            <span className="pe-dl-mock-row"><span>Pages</span><span>All</span></span>
            <span className="pe-dl-mock-btns"><span>Cancel</span><span className="pe-dl-mock-save">Save</span></span>
          </div>
          <ol className="pe-dl-steps">
            <li>Set <b>Destination</b> (or <b>Printer</b>) to <b>Save as PDF</b>.</li>
            <li>Click <b>Save</b> and choose where to keep the file.</li>
          </ol>
          <p className="pe-dl-hint">On a phone, use <b>Share</b> or <b>Save as PDF</b> in the print screen.</p>
          <label className="pe-dl-check">
            <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} /> Don’t show this again
          </label>
          <span className="pe-dl-help-btns">
            <button type="button" className="pe-dl-secondary" onClick={() => setHelp(false)}>Back</button>
            <button type="button" className="pe-dl-primary" onClick={openPrintWindow} autoFocus>Open print window</button>
          </span>
        </div>
      )}
    </span>
  );
}
