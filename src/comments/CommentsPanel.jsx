// Comments between the students of a group (PEER-50), beside the document: select words, write,
// tag someone with @, answer, and mark it solved. Everyone in the group may comment on every
// section, also one they can't write in.
import React, { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/Dialog';
import { timeAgo } from '../editor/docStatus';
import { MAX_COMMENT, mentionsIn, threadsOf } from '../utils/comments';

const when = (at) => (at ? timeAgo(at.toMillis?.() ?? new Date(at).getTime()) : 'just now');

/** A comment's words with the tagged members in bold. */
function Words({ text, members }) {
  const names = members.map((m) => m.name).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return <p className="pc-text">{text}</p>;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))(?![\\p{L}\\p{N}_])`, 'giu');
  return <p className="pc-text">{text.split(re).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</p>;
}

/** The box to write in: text, "Tag…" and a button. */
function Writer({ label, button, initial = '', members, uid, disabled = false, autoFocus = false, onSend, onCancel }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);
  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);
  const others = members.filter((m) => m.id !== uid);

  const tag = (name) => {
    const at = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, at);
    setText(`${before}${before && !/\s$/.test(before) ? ' ' : ''}@${name} ${text.slice(at)}`.slice(0, MAX_COMMENT));
    box.current?.focus();
  };
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy || disabled) return;
    setBusy(true);
    setError('');
    try {
      await onSend(text.trim(), mentionsIn(text, others));
      setText('');
    } catch (err) {
      setError(err.message || 'It could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="pc-write" onSubmit={send}>
      <textarea ref={box} aria-label={label} placeholder={label} rows={3} maxLength={MAX_COMMENT} value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p className="pc-error" role="alert">{error}</p>}
      <div className="pc-row">
        <button type="submit" className="pe-text-btn primary" disabled={busy || disabled || !text.trim()}>{busy ? 'Saving…' : button}</button>
        {onCancel && <button type="button" className="pe-text-btn" onClick={onCancel}>Cancel</button>}
        {others.length > 0 && (
          <select className="pe-select" aria-label="Tag someone" value="" onChange={(e) => tag(e.target.value)}>
            <option value="" disabled>@ Tag…</option>
            {others.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
          </select>
        )}
      </div>
    </form>
  );
}

function Comment({ c, members, uid, canWrite, onSave, onDelete }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="pc-comment">
      <div className="pc-who"><strong>{c.by === uid ? 'You' : c.byName}</strong> <span>{when(c.at)}{c.editedAt ? ' · edited' : ''}</span></div>
      {editing ? (
        <Writer
          label="Change your comment"
          button="Save"
          initial={c.text}
          members={[]}
          uid={uid}
          autoFocus
          onCancel={() => setEditing(false)}
          onSend={async (text) => {
            await onSave(text);
            setEditing(false);
          }}
        />
      ) : (
        <Words text={c.text} members={members} />
      )}
      {canWrite && c.by === uid && !editing && (
        <div className="pc-links">
          <button type="button" onClick={() => setEditing(true)}>Edit</button>
          <button type="button" onClick={onDelete}>Delete</button>
        </div>
      )}
    </div>
  );
}

/**
 * anchor: the words selected now ({ exact, ... }) or null. found: ids whose words are still in the
 * text on screen. sections: [{ id, title }]; sectionId: the one on screen, or null for the whole text.
 */
export default function CommentsPanel({ items, actions, members, uid, canWrite, anchor, sectionId = null, sections = [], found, activeId, onActive, onClose, darkMode }) {
  const [solved, setSolved] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [doomed, setDoomed] = useState(null);
  const [error, setError] = useState('');
  const list = useRef(null);
  const threads = threadsOf(items);
  const done = threads.filter((t) => t.resolved).length;
  const shown = threads.filter((t) => t.resolved === solved);
  const titles = new Map(sections.map((s) => [s.id, s.title]));

  useEffect(() => {
    if (activeId) list.current?.querySelector(`[data-thread="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const run = async (work) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message || 'It could not be saved. Try again.');
    }
  };

  return (
    <aside className="pe-side" aria-label="Comments">
      <div className="pe-side-head">
        <strong>Comments</strong>
        <button type="button" className="pe-text-btn" onClick={onClose} aria-label="Close comments">×</button>
      </div>
      <p className="pc-note">Only your group sees these, not your lecturer.</p>
      {canWrite && (
        <div className="pc-new">
          {anchor ? <blockquote>{anchor.exact.length > 140 ? `${anchor.exact.slice(0, 140)}…` : anchor.exact}</blockquote> : <p className="pc-hint">Select some words in the document to comment on them.</p>}
          <Writer
            label="Write a comment"
            button="Comment"
            members={members}
            uid={uid}
            disabled={!anchor}
            onSend={async (text, mentions) => {
              const { id } = await actions.add({ quote: anchor, ...(sectionId ? { sectionId } : {}), text, mentions });
              setSolved(false);
              onActive(id);
            }}
          />
        </div>
      )}
      <div className="pc-tabs" role="group" aria-label="Which comments">
        <button type="button" aria-pressed={!solved} onClick={() => setSolved(false)}>Open ({threads.length - done})</button>
        <button type="button" aria-pressed={solved} onClick={() => setSolved(true)}>Solved ({done})</button>
      </div>
      {error && <p className="pc-error" role="alert">{error}</p>}
      <ul ref={list} className="pc-list">
        {!shown.length && <li className="pc-hint">{solved ? 'No solved comments.' : 'No open comments.'}</li>}
        {shown.map((t) => {
          const elsewhere = sectionId && t.sectionId && t.sectionId !== sectionId;
          const gone = elsewhere && sections.length > 0 && !titles.has(t.sectionId);
          return (
            <li key={t.id} data-thread={t.id} className={t.id === activeId ? 'is-active' : undefined}>
              <button type="button" className="pc-quote" onClick={() => onActive(t.id, gone ? null : t.sectionId)} title="Show in the document">
                {t.quote?.exact}
              </button>
              {elsewhere && <span className="pc-where">{gone ? 'In a deleted section' : `In “${titles.get(t.sectionId) || 'another section'}”`}</span>}
              {!elsewhere && !found.has(t.id) && <span className="pc-where">These words have been changed since.</span>}
              {[t, ...t.replies].map((c) => (
                <Comment
                  key={c.id}
                  c={c}
                  members={members}
                  uid={uid}
                  canWrite={canWrite}
                  onSave={(text) => actions.update(c.id, { text })}
                  onDelete={() => setDoomed(c)}
                />
              ))}
              {t.resolved && <p className="pc-hint">Solved by {t.resolvedBy === uid ? 'you' : t.resolvedByName}</p>}
              {canWrite && (replyTo === t.id ? (
                <Writer
                  label="Write a reply"
                  button="Reply"
                  members={members}
                  uid={uid}
                  autoFocus
                  onCancel={() => setReplyTo(null)}
                  onSend={async (text, mentions) => {
                    await actions.add({ parentId: t.id, text, mentions });
                    setReplyTo(null);
                  }}
                />
              ) : (
                <div className="pc-row">
                  <button type="button" className="pe-text-btn" onClick={() => setReplyTo(t.id)}>Reply</button>
                  <button type="button" className="pe-text-btn" onClick={() => run(() => actions.update(t.id, { resolved: !t.resolved }))}>
                    {t.resolved ? 'Open again' : 'Mark as solved'}
                  </button>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      {doomed && (
        <ConfirmDialog
          title="Delete this comment?"
          confirmLabel="Delete"
          danger
          darkMode={darkMode}
          onClose={() => setDoomed(null)}
          onConfirm={() => {
            const { id } = doomed;
            setDoomed(null);
            run(() => actions.remove(id));
          }}
        >
          <p>{!doomed.parentId && items.some((c) => c.parentId === doomed.id) ? 'Its replies are deleted too. This can’t be undone.' : 'This can’t be undone.'}</p>
        </ConfirmDialog>
      )}
    </aside>
  );
}
