// PEER-70: the practice page. The real editor (same schema, toolbar, "/" menu and shortcuts) in a
// window of its own, with a list of small tasks that tick themselves as they are done. Nothing
// here is saved or sent: no live editing, no autosave, and none of the writing-time, edit or paste
// tracking the real document has (that lives in WorkspaceEditor / WorkspacePanel, not used here).
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorView } from 'prosemirror-view';
import { createEditorState, nodeViews } from '../editor/view';
import { linkRange, setLink } from '../editor/commands';
import EditorToolbar, { LinkForm } from '../editor/EditorToolbar';
import FindBar from '../editor/FindBar';
import Outline from '../editor/Outline';
import ShortcutsDialog from '../editor/ShortcutsDialog';
import SlashMenu from '../editor/SlashMenu';
import DemoClip from './DemoClip';
import { PRACTICE_START, PRACTICE_TASKS, practiceDone } from './onboarding';
import '../editor/editor.css';
import '../components/workspace-editor.css';
import './onboarding.css';

export default function PracticeEditor({ darkMode = false, onClose }) {
  const mountRef = useRef(null);
  const pageRef = useRef(null);
  const slashKeys = useRef(null);
  const [view, setView] = useState(null);
  const [state, setState] = useState(null);
  const [round, setRound] = useState(0); // "Start over" makes a fresh editor
  const [linkOpen, setLinkOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const dialogOpen = linkOpen || shortcutsOpen;
  const dialogRef = useRef(false);
  dialogRef.current = dialogOpen || findOpen;

  useEffect(() => {
    const v = new EditorView(mountRef.current, {
      state: createEditorState({ html: PRACTICE_START, placeholder: 'Type here, or type / for the menu', slashKeys }),
      nodeViews,
      attributes: { class: 'ProseMirror pe-doc', spellcheck: 'true', 'aria-label': 'Practice page', role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (_v, e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setLinkOpen(true); return true; }
        if (mod && e.key === '/') { e.preventDefault(); setShortcutsOpen(true); return true; }
        if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); setFindOpen(true); return true; }
        return false;
      },
      dispatchTransaction(tr) {
        if (this.isDestroyed) return;
        const next = this.state.apply(tr);
        this.updateState(next);
        setState(next);
      },
    });
    setView(v);
    setState(v.state);
    // Start on the empty second line, ready to type.
    v.focus();
    return () => v.destroy();
  }, [round]);

  // Escape closes the practice page, unless one of its own boxes is open (they close first).
  useEffect(() => {
    const before = document.activeElement;
    const onKey = (e) => {
      if (e.key !== 'Escape' || dialogRef.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, []);

  const done = useMemo(() => (state ? practiceDone(state.doc.toJSON()) : []), [state]);
  const all = done.length === PRACTICE_TASKS.length;
  const next = PRACTICE_TASKS.find((t) => !done.includes(t.id));
  const startOver = useCallback(() => {
    setLinkOpen(false);
    setFindOpen(false);
    setOutlineOpen(false);
    setRound((r) => r + 1);
  }, []);
  const toolbarEditor = view && state ? { view, state, live: false } : null;

  return createPortal(
    <div className="ob-root ob-practice" data-theme={darkMode ? 'dark' : 'light'}>
      <div className="ob-practice-win" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="ob-practice-head">
          <div>
            <h2 id={titleId}>Practice page</h2>
            <p>Try the editor here. Nothing on this page is saved, tracked or shared, and your real document is not touched.</p>
          </div>
          <div className="ob-buttons">
            <button type="button" className="ob-btn" onClick={startOver}>Start over</button>
            <button type="button" className="ob-btn is-main" onClick={() => closeRef.current()}>Close</button>
          </div>
        </header>
        <div className="ob-practice-body">
          <div className={`pe-shell ob-practice-editor${darkMode ? ' pe-dark' : ''}`}>
            <div className="workspace-editor-root pe-root">
              <EditorToolbar
                editor={toolbarEditor}
                onLink={() => setLinkOpen(true)}
                onFind={() => setFindOpen((v) => !v)}
                onOutline={() => setOutlineOpen((v) => !v)}
                outlineOpen={outlineOpen}
                onShortcuts={() => setShortcutsOpen(true)}
              />
              {findOpen && view && <FindBar view={view} state={state} onClose={() => { setFindOpen(false); view.focus(); }} />}
              {linkOpen && view && (
                <LinkForm
                  initial={linkRange(view.state)?.href || ''}
                  onApply={(href) => {
                    const ok = setLink(href)(view.state, view.dispatch);
                    if (ok) { setLinkOpen(false); view.focus(); }
                    return ok;
                  }}
                  onRemove={() => { setLink('')(view.state, view.dispatch); setLinkOpen(false); view.focus(); }}
                  onClose={() => { setLinkOpen(false); view.focus(); }}
                />
              )}
              {shortcutsOpen && <ShortcutsDialog darkMode={darkMode} onClose={() => { setShortcutsOpen(false); view?.focus(); }} />}
              <div className="pe-work">
                {outlineOpen && view && <Outline view={view} state={state} onClose={() => setOutlineOpen(false)} />}
                <div className="workspace-editor-canvas ob-practice-canvas">
                  <div className="workspace-editor-gdoc-column">
                    <div className="workspace-editor-gdoc-page pe-page ob-practice-page" ref={pageRef}>
                      <div ref={mountRef} key={round} />
                      <SlashMenu view={view} state={state} keys={slashKeys} container={pageRef.current} ctx={{}} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <aside className="ob-practice-tasks" aria-label="Practice tasks">
            <div className="ob-check-head">
              <h3>Your tasks</h3>
              <span className="ob-check-count" aria-live="polite">{done.length} of {PRACTICE_TASKS.length}</span>
            </div>
            <div className="ob-bar" aria-hidden="true"><span style={{ width: `${Math.round((done.length / PRACTICE_TASKS.length) * 100)}%` }} /></div>
            {all ? (
              <div className="ob-practice-done">
                <DemoClip name="done" />
                <p><b>Well done!</b> You know the editor’s main tools. Close this page to get back to your document.</p>
                <button type="button" className="ob-btn is-main" onClick={() => closeRef.current()}>Back to my document</button>
              </div>
            ) : (
              <ol className="ob-items ob-practice-list">
                {PRACTICE_TASKS.map((t) => {
                  const ok = done.includes(t.id);
                  const now = next?.id === t.id;
                  return (
                    <li key={t.id} className={`ob-item${ok ? ' is-done' : ''}${now ? ' is-next' : ''}`}>
                      <span className="ob-tick" aria-hidden="true">{ok ? '✓' : ''}</span>
                      <span className="ob-item-text">
                        <span className="ob-item-label">{t.label}{ok ? <span className="ob-sr"> (done)</span> : null}</span>
                        {(now || !ok) && <span className="ob-item-hint">{t.hint}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}
