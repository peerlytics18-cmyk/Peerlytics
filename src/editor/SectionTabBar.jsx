// The tabs of a document, under the toolbar (Google Docs-style, PEER-31). Each tab shows its
// number, title, a status dot and who is writing in it. Tabs live in the live Yjs document
// (src/collab/tabs.js, behind doc_tabs_enabled); owners per tab come with sections (PEER-32).
import React, { useEffect, useRef, useState } from 'react';
import { fragmentName } from '../collab/tabs';
import { formatNames } from './docStatus';

function TabMenu({ onRename, onAddChild, onDelete, canAddChild, onClose }) {
  const ref = useRef(null);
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
  }, [onClose]);
  return (
    <div className="pe-tab-menu" role="menu" ref={ref}>
      <button type="button" role="menuitem" onClick={onRename}>
        Rename
      </button>
      {canAddChild && (
        <button type="button" role="menuitem" onClick={onAddChild}>
          Add sub-tab
        </button>
      )}
      <button type="button" role="menuitem" className="danger" onClick={onDelete}>
        Delete…
      </button>
    </div>
  );
}

/**
 * tabs: [{ id, title, depth }] in order. activeId: the tab on screen.
 * activeTone: the status of the tab on screen ('saved' | 'pending' | 'error' | 'editing' | 'idle').
 * editors: { [fragmentName]: [{ name, color }] } other people per tab.
 * Actions throw an Error with a message to show (e.g. too many tabs).
 */
export default function SectionTabBar({ tabs, activeId, activeTone, editors = {}, canEdit, maxDepth = 3, onSelect, onAdd, onRename, onRemove, onError }) {
  const [menuFor, setMenuFor] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(null);

  const attempt = (fn) => {
    try {
      fn();
    } catch (err) {
      onError?.(err.message || 'That did not work.');
    }
  };

  const startRename = (tab) => {
    setMenuFor(null);
    setRenaming(tab.id);
    setDraft(tab.title);
  };
  const finishRename = (save) => {
    if (save && renaming && draft.trim()) attempt(() => onRename(renaming, draft));
    setRenaming(null);
  };

  const confirmTab = tabs.find((t) => t.id === confirming);
  // Numbers like 1, 2, 2.1, 3 follow the outline.
  const counters = [];
  const numbered = tabs.map((tab) => {
    counters.length = tab.depth + 1;
    counters[tab.depth] = (counters[tab.depth] || 0) + 1;
    return { ...tab, number: counters.map((n) => n || 1).join('.') };
  });

  return (
    <div className="pe-tabbar-wrap">
      <div className="pe-tabbar" role="tablist" aria-label="Document tabs">
        {numbered.map((tab) => {
          const active = tab.id === activeId;
          const here = editors[fragmentName(tab.id)] || [];
          const tone = active ? activeTone : here.length ? 'editing' : 'saved';
          const sub = here.length ? `${formatNames(here.map((e) => e.name))} editing` : active ? 'You are here' : ' ';
          return (
            <div key={tab.id} className={`pe-tab${active ? ' is-active' : ''}`} style={{ '--depth': tab.depth }}>
              {renaming === tab.id ? (
                <input
                  className="pe-tab-rename"
                  aria-label="Tab name"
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
                  role="tab"
                  aria-selected={active}
                  className="pe-tab-main"
                  title={tab.title}
                  onClick={() => onSelect(tab.id)}
                  onDoubleClick={() => canEdit && startRename(tab)}
                >
                  <span className="pe-tab-title">
                    <span className={`pe-dot pe-dot-${tone}`} aria-hidden="true" />
                    <span className="pe-tab-num">{tab.number}.</span>
                    <span className="pe-tab-name">{tab.title}</span>
                  </span>
                  <span className="pe-tab-sub">
                    {here.slice(0, 3).map((e) => (
                      <span key={e.name} className="pe-tab-face" style={{ background: e.color }} aria-hidden="true" />
                    ))}
                    {sub}
                  </span>
                </button>
              )}
              {canEdit && renaming !== tab.id && (
                <button
                  type="button"
                  className="pe-tab-more"
                  aria-label={`More for ${tab.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menuFor === tab.id}
                  onClick={() => setMenuFor(menuFor === tab.id ? null : tab.id)}
                >
                  ⋯
                </button>
              )}
              {menuFor === tab.id && (
                <TabMenu
                  canAddChild={tab.depth + 1 < maxDepth}
                  onClose={() => setMenuFor(null)}
                  onRename={() => startRename(tab)}
                  onAddChild={() => {
                    setMenuFor(null);
                    attempt(() => {
                      const id = onAdd({ title: 'Untitled tab', parentId: tab.id });
                      if (id) onSelect(id);
                    });
                  }}
                  onDelete={() => {
                    setMenuFor(null);
                    setConfirming(tab.id);
                  }}
                />
              )}
            </div>
          );
        })}
        {canEdit && (
          <button
            type="button"
            className="pe-tab-add"
            onClick={() =>
              attempt(() => {
                const id = onAdd({ title: 'Untitled tab' });
                if (id) onSelect(id);
              })
            }
          >
            + Tab
          </button>
        )}
      </div>
      {confirmTab && (
        <div className="pe-tab-confirm" role="alertdialog" aria-labelledby="pe-tab-confirm-text">
          <span id="pe-tab-confirm-text">
            Delete “{confirmTab.title}”, its sub-tabs and their text for everyone? This can’t be undone.
          </span>
          <button type="button" className="pe-text-btn" onClick={() => setConfirming(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="pe-text-btn danger"
            onClick={() => {
              attempt(() => onRemove(confirmTab.id));
              setConfirming(null);
            }}
          >
            Delete tab
          </button>
        </div>
      )}
    </div>
  );
}
