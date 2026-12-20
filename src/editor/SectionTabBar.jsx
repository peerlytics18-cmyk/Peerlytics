// The sections of a document, under the toolbar (Google Docs-style tabs, PEER-31/32). Each tab
// shows its number, title, status, owner, a lock when this person can't write in it, and who
// is writing in it now. Sections live in Firestore and change only through the backend
// (src/collab/useSections.js); the collab server enforces who may write in each.
import React, { useEffect, useRef, useState } from 'react';
import { MAX_SECTION_DEPTH, SECTION_STATUSES, STATUS_LABELS } from '../utils/sections';
import { formatNames, initials } from './docStatus';

function useDismiss(ref, onClose) {
  useEffect(() => {
    const close = (e) => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    const esc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [ref, onClose]);
}

/** The ⋯ menu of one section. `view` switches between the main list and its sub-lists. */
function SectionMenu({ section, uid, members, onClose, run, onRename, onAddChild, onDelete }) {
  const ref = useRef(null);
  const [view, setView] = useState('main');
  const [editors, setEditors] = useState(section.editorIds);
  useDismiss(ref, onClose);
  const mine = section.ownerId === uid;
  const others = members.filter((m) => m.id !== section.ownerId);
  const item = (label, onClick, extra = {}) => (
    <button type="button" role="menuitem" onClick={onClick} {...extra}>
      {label}
    </button>
  );

  let body;
  if (view === 'status') {
    body = SECTION_STATUSES.map((status) => (
      <button
        key={status}
        type="button"
        role="menuitemradio"
        aria-checked={section.status === status}
        onClick={() => run(() => section.setStatus(status))}
      >
        <span className={`pe-dot pe-status-${status}`} aria-hidden="true" /> {STATUS_LABELS[status]}
      </button>
    ));
  } else if (view === 'owner') {
    body = others.length ? (
      others.map((m) => item(m.id === uid ? `${m.name} (you)` : m.name, () => run(() => section.handOver(m.id)), { key: m.id }))
    ) : (
      <p className="pe-menu-note">Nobody else is in this group.</p>
    );
  } else if (view === 'editors') {
    body = (
      <>
        <p className="pe-menu-note">Editors can write in this section. Only you manage it.</p>
        {others.map((m) => (
          <label key={m.id} className="pe-menu-check">
            <input
              type="checkbox"
              checked={editors.includes(m.id)}
              onChange={(e) => setEditors((list) => (e.target.checked ? [...list, m.id] : list.filter((id) => id !== m.id)))}
            />
            {m.name}
          </label>
        ))}
        {item('Save editors', () => run(() => section.setEditors(editors)), { className: 'pe-menu-primary' })}
      </>
    );
  } else if (section.canManage) {
    body = (
      <>
        {!section.ownerId && item('Claim this section', () => run(() => section.claim()))}
        {item('Rename', onRename)}
        {section.depth + 1 < MAX_SECTION_DEPTH && item('Add sub-section', onAddChild)}
        {item('Set status…', () => setView('status'))}
        {item(section.ownerId ? 'Hand over to…' : 'Give to…', () => setView('owner'))}
        {mine && item('Editors…', () => setView('editors'))}
        {mine && item('Release (anyone can write)', () => run(() => section.release()))}
        {item('Delete…', onDelete, { className: 'danger' })}
      </>
    );
  } else {
    body = (
      <>
        <p className="pe-menu-note">
          {section.ownerName || 'Another member'} owns this section. {section.canWrite ? 'You are an editor.' : 'You can read it.'}
        </p>
        {section.depth + 1 < MAX_SECTION_DEPTH && item('Add sub-section', onAddChild)}
      </>
    );
  }

  return (
    <div className="pe-tab-menu" role="menu" ref={ref} aria-label={`${section.title} options`}>
      {view !== 'main' && item('‹ Back', () => setView('main'), { className: 'pe-menu-back' })}
      {body}
    </div>
  );
}

/**
 * sections: from useSections (outline order, with number, canWrite, canManage). activeId: the
 * section on screen. activeTone: the save state of the one on screen. editors: { [id]: [{ name,
 * color }] } other people per section. members: [{ id, name }] of the group. canChange: false
 * after the deadline, a submission or the lock. actions: useSections' functions (promises).
 */
export default function SectionTabBar({ sections, activeId, activeTone, editors = {}, members = [], uid, canChange, actions, onSelect, onError }) {
  const [menuFor, setMenuFor] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setMenuFor(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError?.(err.message || 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  const bind = (s) => ({
    ...s,
    claim: () => actions.claim(s.id),
    handOver: (to) => actions.handOver(s.id, to),
    release: () => actions.release(s.id),
    setStatus: (status) => actions.setStatus(s.id, status),
    setEditors: (ids) => actions.setEditors(s.id, ids),
  });
  const startRename = (s) => {
    setMenuFor(null);
    setRenaming(s.id);
    setDraft(s.title);
  };
  const finishRename = (save) => {
    const id = renaming;
    setRenaming(null);
    if (save && id && draft.trim()) run(() => actions.rename(id, draft));
  };
  const add = (parentId = null) =>
    run(async () => {
      const id = await actions.add({ title: 'Untitled section', parentId });
      if (id) onSelect(id);
    });

  const confirmSection = sections.find((s) => s.id === confirming);
  const active = sections.find((s) => s.id === activeId);

  return (
    <div className="pe-tabbar-wrap" aria-busy={busy}>
      {/* PEER-61: a group of buttons, not a tablist: each section also has its own "⋯" menu button,
          which a tablist may not hold. The open one is aria-current. */}
      <div className="pe-tabbar" role="group" aria-label="Document sections" data-tour="doc-sections">
        {sections.map((s) => {
          const isActive = s.id === activeId;
          const here = editors[s.id] || [];
          const owner = s.ownerId === uid ? 'You' : s.ownerName || (s.ownerId ? 'Member' : null);
          let sub;
          if (here.length) sub = `${formatNames(here.map((e) => e.name))} editing`;
          else if (isActive) sub = 'You are here';
          else sub = owner ? `Owner: ${owner}` : 'Open to everyone';
          return (
            <div key={s.id} className={`pe-tab${isActive ? ' is-active' : ''}`} style={{ '--depth': s.depth }}>
              {renaming === s.id ? (
                <input
                  className="pe-tab-rename"
                  aria-label="Section name"
                  autoFocus
                  maxLength={100}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => finishRename(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') finishRename(true);
                    if (e.key === 'Escape') finishRename(false);
                  }}
                />
              ) : (
                <button
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  className="pe-tab-main"
                  title={`${s.title} · ${STATUS_LABELS[s.status]}${owner ? ` · owner: ${owner}` : ''}${s.canWrite ? '' : ' · view only'}`}
                  onClick={() => onSelect(s.id)}
                  onDoubleClick={() => canChange && s.canManage && startRename(s)}
                >
                  <span className="pe-tab-title">
                    <span className={`pe-dot pe-status-${s.status}${isActive && activeTone === 'error' ? ' pe-dot-error' : ''}`} aria-hidden="true" />
                    <span className="pe-tab-num">{s.number}.</span>
                    <span className="pe-tab-name">{s.title}</span>
                    {!s.canWrite && (
                      <span className="pe-lock" aria-label="View only" role="img">
                        🔒
                      </span>
                    )}
                    {s.ownerId && (
                      <span className="pe-owner" aria-hidden="true" title={owner}>
                        {initials(s.ownerName || '?')}
                      </span>
                    )}
                  </span>
                  <span className="pe-tab-sub">
                    {here.slice(0, 3).map((e) => (
                      <span key={e.name} className="pe-tab-face" style={{ background: e.color }} aria-hidden="true" />
                    ))}
                    {sub}
                  </span>
                </button>
              )}
              {canChange && renaming !== s.id && (
                <button
                  type="button"
                  className="pe-tab-more"
                  aria-label={`More for ${s.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === s.id}
                  disabled={busy}
                  onClick={() => setMenuFor(menuFor === s.id ? null : s.id)}
                >
                  ⋯
                </button>
              )}
              {menuFor === s.id && (
                <SectionMenu
                  section={bind(s)}
                  uid={uid}
                  members={members}
                  run={run}
                  onClose={() => setMenuFor(null)}
                  onRename={() => startRename(s)}
                  onAddChild={() => add(s.id)}
                  onDelete={() => {
                    setMenuFor(null);
                    setConfirming(s.id);
                  }}
                />
              )}
            </div>
          );
        })}
        {canChange && (
          <button type="button" className="pe-tab-add" disabled={busy} onClick={() => add()}>
            + Section
          </button>
        )}
      </div>
      {active && !active.canWrite && canChange && (
        <p className="pe-section-note" role="status">
          🔒 {active.ownerName || 'Another member'} owns “{active.title}”, so you can read it but not change it. Ask them to add you
          as an editor.
        </p>
      )}
      {confirmSection && (
        <div className="pe-tab-confirm" role="alertdialog" aria-labelledby="pe-tab-confirm-text">
          <span id="pe-tab-confirm-text">
            Delete “{confirmSection.title}”, its sub-sections and their text for everyone? This can’t be undone.
          </span>
          <button type="button" className="pe-text-btn" onClick={() => setConfirming(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="pe-text-btn danger"
            onClick={() => {
              const id = confirmSection.id;
              setConfirming(null);
              run(() => actions.remove(id));
            }}
          >
            Delete section
          </button>
        </div>
      )}
    </div>
  );
}
