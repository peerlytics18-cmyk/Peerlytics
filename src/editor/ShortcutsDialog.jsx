// PEER-60: every keyboard shortcut of the editor, opened with Ctrl + / (⌘ + / on a Mac) or the
// toolbar's keyboard button. The list is src/editor/shortcuts.js.
import React, { useMemo } from 'react';
import Dialog from '../components/Dialog';
import { SHORTCUT_GROUPS, TYPING_SHORTCUTS, isMacPlatform, keyParts } from './shortcuts';

function Keys({ parts }) {
  return (
    <span className="pe-keys">
      {parts.map((p, i) => (
        <React.Fragment key={i}>{i > 0 && <span aria-hidden="true">+</span>}<kbd>{p}</kbd></React.Fragment>
      ))}
    </span>
  );
}

export default function ShortcutsDialog({ darkMode, onClose }) {
  const mac = useMemo(() => isMacPlatform(), []);
  return (
    <Dialog title="Keyboard shortcuts" size="large" darkMode={darkMode} onClose={onClose}>
      <div className="pe-shortcuts">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`sc-${group.title}`}>
            <h3 id={`sc-${group.title}`}>{group.title}</h3>
            <dl>
              {group.items.map(([key, label]) => (
                <div key={key}><dt>{label}</dt><dd><Keys parts={keyParts(key, mac)} /></dd></div>
              ))}
            </dl>
          </section>
        ))}
        <section aria-labelledby="sc-typing">
          <h3 id="sc-typing">Type at the start of a line</h3>
          <dl>
            {TYPING_SHORTCUTS.map(([typed, label]) => (
              <div key={typed}><dt>{label}</dt><dd><kbd>{typed.trim() || typed}</kbd>{typed.endsWith(' ') && <span className="pe-keys-then"> then space</span>}</dd></div>
            ))}
          </dl>
        </section>
      </div>
    </Dialog>
  );
}
