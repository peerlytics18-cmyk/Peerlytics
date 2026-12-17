// Find and replace (PEER-48, Ctrl+F in the document). It looks in the section on screen.
import React, { useEffect, useRef, useState } from 'react';
import { MAX_REPLACE, findKey, findStep, replaceAll, replaceCurrent, search } from './find.js';

export default function FindBar({ view, state, oneSection, onClose }) {
  const [query, setQuery] = useState(() => {
    const { from, to } = view.state.selection;
    const picked = to - from < 60 ? view.state.doc.textBetween(from, to, '\n') : '';
    return picked.includes('\n') ? '' : picked;
  });
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const input = useRef(null);
  const { matches, index } = findKey.getState(state);
  const run = (cmd) => cmd(view.state, view.dispatch);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  useEffect(() => {
    search(query, matchCase)(view.state, view.dispatch);
  }, [view, query, matchCase]);
  // The buttons go off with the last match; keep the focus here, so Escape still closes this.
  useEffect(() => {
    if (!matches.length && document.activeElement === document.body) input.current?.focus();
  }, [matches.length]);
  // Leaving takes the highlights away.
  useEffect(() => () => {
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(findKey, { query: '' }));
  }, [view]);

  const count = !query ? '' : matches.length ? `${index + 1} of ${matches.length}` : 'Not found';
  return (
    <div
      className="pe-find"
      role="search"
      aria-label="Find and replace"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <form onSubmit={(e) => { e.preventDefault(); run(findStep(1)); }}>
        <input ref={input} aria-label="Find" placeholder={oneSection ? 'Find in this section' : 'Find'} value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); run(findStep(-1)); } }} />
        <span className="pe-find-count" role="status">{count}</span>
        <button type="button" className="pe-text-btn" disabled={!matches.length} onClick={() => run(findStep(-1))}>Previous</button>
        <button type="submit" className="pe-text-btn" disabled={!matches.length}>Next</button>
        <label className="pe-find-case"><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case</label>
      </form>
      <form onSubmit={(e) => { e.preventDefault(); run(replaceCurrent(replacement)); }}>
        <input aria-label="Replace with" placeholder="Replace with" value={replacement} maxLength={MAX_REPLACE} onChange={(e) => setReplacement(e.target.value)} />
        <button type="submit" className="pe-text-btn" disabled={!matches.length}>Replace</button>
        <button type="button" className="pe-text-btn" disabled={!matches.length} onClick={() => run(replaceAll(replacement))}>Replace all</button>
      </form>
      <button type="button" className="pe-text-btn" onClick={onClose} aria-label="Close find">×</button>
    </div>
  );
}
