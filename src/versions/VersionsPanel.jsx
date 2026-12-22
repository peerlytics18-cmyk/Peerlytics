// Earlier versions of the section on screen (PEER-50): save one with a name, compare one with the
// text as it is now, and put it back.
import React, { useEffect, useMemo, useState } from 'react';
import Dialog from '../components/Dialog';
import { timeAgo } from '../editor/docStatus';
import { subscribeSnapshots } from '../firebase/firestoreService';
import { MAX_VERSION_NAME, versionLabel } from './snapshots';
import { diffCounts, diffText } from './textDiff';

const PAGE = 30;
const ms = (v) => v.at?.toMillis?.() ?? Date.now();
const fullDate = (v) => new Date(ms(v)).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Old text against the text now. Colour is never the only sign: removed is struck through, added underlined. */
function Compare({ before, now }) {
  const blocks = useMemo(() => diffText(before, now), [before, now]);
  const { added, removed } = diffCounts(blocks);
  if (!added && !removed) return <p>The words are the same as now. Only the formatting or pictures can differ.</p>;
  return (
    <>
      <p className="pv-legend">
        Since this version: <ins>{added} {added === 1 ? 'word' : 'words'} added</ins>, <del>{removed} {removed === 1 ? 'word' : 'words'} removed</del>
      </p>
      <div className="pv-diff" tabIndex={0} aria-label="What changed since this version">
        {blocks.map((b, i) => (
          <p key={i}>
            {b.parts.map((p, j) => (p.type === 'ins' ? <ins key={j}>{p.text}</ins> : p.type === 'del' ? <del key={j}>{p.text}</del> : <span key={j}>{p.text}</span>))}
          </p>
        ))}
      </div>
    </>
  );
}

/**
 * getText() -> the section's text now. onSave(name) keeps it. onRestore(version) puts one back, or
 * null when this person can't write here; `blocked` says why not, if so.
 */
export default function VersionsPanel({ groupId, fileId, sectionId, sectionTitle, getText, onSave, onRestore, blocked = '', onClose, darkMode }) {
  const [list, setList] = useState(null);
  const [max, setMax] = useState(PAGE);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(null); // { version, now }
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const visible = (list || []).filter((v) => [versionLabel(v), v.byName].some((s) => String(s || '').toLowerCase().includes(query.trim().toLowerCase())));

  useEffect(() => {
    setList(null);
    return subscribeSnapshots(groupId, fileId, sectionId, max, setList, () => {
      setList([]);
      setMessage('The versions could not be loaded.');
    });
  }, [groupId, fileId, sectionId, max]);

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setMessage('');
    try {
      await onSave(name);
      setName('');
      setMessage('Version saved.');
    } catch (err) {
      setMessage(err.message || 'The version could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => {
    setBusy(true);
    setProblem('');
    try {
      setMessage(await onRestore(open.version));
      setOpen(null);
    } catch (err) {
      setProblem(err.message || 'The version could not be put back. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="pe-side" aria-label="Versions">
      <div className="pe-side-head">
        <strong>Versions{sectionTitle ? ` of “${sectionTitle}”` : ''}</strong>
        <button type="button" className="pe-text-btn" onClick={onClose} aria-label="Close versions">×</button>
      </div>
      <p className="pc-note">Saved by itself when someone starts writing, every 10 minutes while they write, and when they leave.</p>
      {onSave && (
        <form className="pc-row" onSubmit={save}>
          <input className="pv-name" aria-label="Name for this version" placeholder="Name, e.g. First draft" maxLength={MAX_VERSION_NAME} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="pe-text-btn primary" disabled={busy || !name.trim()}>Save version</button>
        </form>
      )}
      {message && <p className="pc-hint" role="status">{message}</p>}
      {Boolean(list?.length) && <input className="pv-name" type="search" aria-label="Search versions" placeholder="Search versions or authors" value={query} onChange={(e) => setQuery(e.target.value)} />}
      <ul className="pc-list">
        {list === null && <li className="pc-hint">Loading…</li>}
        {list?.length === 0 && !message && <li className="pc-hint">No versions yet.</li>}
        {list?.length > 0 && visible.length === 0 && <li className="pc-hint">No loaded versions match.</li>}
        {visible.map((v) => (
          <li key={v.id} className="pv-item">
            <button type="button" onClick={() => { setProblem(''); setOpen({ version: v, now: getText() }); }}>
              <strong>{versionLabel(v)}</strong>
              <span>{v.byName} · <time title={fullDate(v)}>{timeAgo(ms(v))}</time> · {v.words} {v.words === 1 ? 'word' : 'words'}</span>
            </button>
          </li>
        ))}
        {list?.length === max && <li><button type="button" className="pe-text-btn" onClick={() => setMax((m) => m + PAGE)}>Show older versions</button></li>}
      </ul>
      {open && (
        <Dialog
          title={versionLabel(open.version)}
          darkMode={darkMode}
          size="wide"
          onClose={() => setOpen(null)}
          footer={
            <>
              <button type="button" className="pd-btn" onClick={() => setOpen(null)}>Close</button>
              {onRestore && <button type="button" className="pd-btn is-main" disabled={busy || Boolean(blocked)} onClick={restore}>{busy ? 'Restoring…' : 'Restore this version'}</button>}
            </>
          }
        >
          <p>{open.version.byName}, {fullDate(open.version)}</p>
          <Compare before={open.version.text} now={open.now} />
          {blocked && <p>{blocked}</p>}
          {onRestore && !blocked && <p>Restoring first keeps the text as it is now, so you can come back to it.</p>}
          {problem && <p className="pd-err" role="alert">{problem}</p>}
        </Dialog>
      )}
    </aside>
  );
}
