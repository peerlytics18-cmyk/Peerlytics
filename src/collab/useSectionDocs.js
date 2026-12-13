// useSectionDocs: the live documents of a document's sections (PEER-32), one per section, all
// over one WebSocket. The collab server lets only a section's owner and editors write in it
// (collab/src/access.js), so here each section is opened knowing whether this person may write.
//
// When that changes (a handover, a release, a new editor), the section is opened again from the
// server with a fresh copy and its device copy is dropped: Yjs ties every later change of a copy
// to the earlier ones, so a copy holding changes the server refused could never sync again.
//
// Returns {
//   status: 'off' | 'connecting' | 'connected' (every section loaded) | 'offline' | 'refused',
//   docFor(id) -> the editor's collab object for that section, or null,
//   allLoaded, exportAll() -> { html, text, tabs } or null until every section is loaded,
//   awarenessOf: [{ id, awareness }] for "who is in which section",
// }
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { collabUrl, cursorColor, documentName } from './collab';
import { openLiveDocument } from './liveDoc';
import { exportSections } from './sectionsExport';
import { collabObject } from './useCollab';

const OFF = { status: 'off', docFor: () => null, allLoaded: false, exportAll: () => null, awarenessOf: [] };

/** Overall status from each section's state. */
export function combinedStatus(states) {
  const list = Object.values(states);
  if (!list.length) return 'connecting';
  if (list.some((s) => s.status === 'refused')) return 'refused';
  if (list.every((s) => s.synced)) return list.some((s) => s.status === 'offline') ? 'offline' : 'connected';
  return 'connecting';
}

export function useSectionDocs({ enabled, offline = false, groupId, fileId, user, sections, loadSeedHtml }) {
  const url = collabUrl(import.meta.env);
  const uid = user?.uid;
  const name = user?.name || user?.displayName || 'Member';
  const [socket, setSocket] = useState(null);
  const handles = useRef(new Map()); // sectionId -> { handle, canWrite }
  // The socket of the file open now. Set as soon as a file opens, before `socket` state catches
  // up, so sections are never opened on the closed socket of the previous file.
  const liveSocket = useRef(null);
  const [states, setStates] = useState({}); // sectionId -> state
  const seedRef = useRef(loadSeedHtml);
  seedRef.current = loadSeedHtml;

  const on = enabled && !!groupId && !!fileId && !!uid && !!url;

  // One socket for the open document.
  useEffect(() => {
    if (!on) return undefined;
    const ws = new HocuspocusProviderWebsocket({ url });
    liveSocket.current = ws;
    setSocket(ws);
    const open = handles.current;
    return () => {
      for (const { handle } of open.values()) handle.destroy();
      open.clear();
      setStates({});
      setSocket(null);
      if (liveSocket.current === ws) liveSocket.current = null;
      ws.destroy();
    };
  }, [on, url, groupId, fileId, uid]);

  // Open, reopen and close section documents as the list and the access change.
  const wanted = useMemo(() => (sections || []).map((s) => `${s.id}:${s.canWrite ? 'w' : 'r'}`).join(','), [sections]);
  useEffect(() => {
    if (!socket || socket !== liveSocket.current) return;
    const open = handles.current;
    const want = new Map((sections || []).map((s) => [s.id, !!s.canWrite]));
    let changed = false;
    for (const [id, entry] of open) {
      if (want.get(id) === entry.canWrite) continue;
      // Deleted, or this person's write access changed: start again from the server.
      entry.handle.destroy({ forget: true });
      open.delete(id);
      changed = true;
    }
    for (const [id, canWrite] of want) {
      if (open.has(id)) continue;
      const handle = openLiveDocument({
        websocketProvider: socket,
        name: documentName(groupId, fileId, id),
        uid,
        offline,
        onState: (state) => setStates((all) => (handles.current.get(id)?.handle === handle ? { ...all, [id]: state } : all)),
      });
      open.set(id, { handle, canWrite });
      changed = true;
    }
    if (changed) {
      setStates(() => Object.fromEntries([...open].map(([id, { handle }]) => [id, handle.state])));
    }
    // `wanted` stands for sections' ids and access.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, wanted, offline, groupId, fileId, uid]);

  const me = useMemo(() => ({ name, color: cursorColor(uid) }), [name, uid]);
  const allLoaded = !!sections?.length && sections.every((s) => states[s.id]?.synced);

  const docFor = useCallback(
    (id) => {
      const entry = handles.current.get(id);
      if (!entry || !states[id]) return null;
      return collabObject(entry.handle, { user: me, loadSeedHtml: () => seedRef.current?.() });
    },
    // states: a new object for the editor whenever its section's state changes.
    [states, me]
  );

  const exportAll = useCallback(() => {
    if (!allLoaded) return null;
    return exportSections(sections, (id) => handles.current.get(id).handle.ydoc);
  }, [allLoaded, sections]);

  return useMemo(() => {
    if (!on) return OFF;
    return {
      status: combinedStatus(states),
      docFor,
      allLoaded,
      exportAll,
      awarenessOf: [...handles.current].map(([id, { handle }]) => ({ id, awareness: handle.provider.awareness })),
    };
  }, [on, states, docFor, allLoaded, exportAll]);
}
