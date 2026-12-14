// useSections: the sections of an open document (PEER-32), live from Firestore, with the actions
// the tab bar offers. Every change goes through the backend (backend/src/sections), which decides
// who may do it; this hook only shows the result.
//
// Returns {
//   enabled, loading, error,
//   sections: [{ id, title, parentId, order, ownerId, ownerName, editorIds, status, depth, number,
//                canWrite, canManage }] in outline order,
//   activeId, active, select(id),
//   add({ title, parentId }) -> id, rename(id, title), move(id, { parentId, index }),
//   claim(id), handOver(id, uid), release(id), setStatus(id, status), setEditors(id, uids), remove(id)
// }
// Actions return promises that reject with an Error whose message can be shown.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { sectionApi } from '../api';
import { subscribeToSections } from '../firebase/firestoreService';
import { describeSections } from '../utils/sections';

const OFF = {
  enabled: false,
  loading: false,
  error: null,
  sections: [],
  activeId: null,
  active: null,
  select: () => {},
};

export function useSections({ enabled, groupId, fileId, uid }) {
  const [raw, setRaw] = useState(null);
  const [error, setError] = useState(null);
  const [activeId, setActiveId] = useState(null);

  useEffect(() => {
    setRaw(null);
    setError(null);
    setActiveId(null);
    if (!enabled || !groupId || !fileId) return undefined;
    let asked = false;
    return subscribeToSections(
      groupId,
      fileId,
      (list) => {
        setRaw(list);
        // The first time anyone opens the file, the backend makes its section list.
        if (!list.length && !asked) {
          asked = true;
          sectionApi.initSections(groupId, fileId).catch((err) => setError(err.message || 'The sections could not be loaded.'));
        }
      },
      (err) => setError(err?.message || 'The sections could not be loaded.')
    );
  }, [enabled, groupId, fileId]);

  const sections = useMemo(() => (raw ? describeSections(raw, uid) : []), [raw, uid]);
  // Keep a section on screen when the active one is deleted by anyone.
  const resolvedId = sections.some((s) => s.id === activeId) ? activeId : sections[0]?.id ?? null;

  const call = useCallback(
    async (fn) => {
      try {
        return await fn();
      } catch (err) {
        throw new Error(err?.message || 'That did not work. Try again.');
      }
    },
    []
  );
  const patch = useCallback((id, body) => call(() => sectionApi.updateSection(groupId, fileId, id, body)), [call, groupId, fileId]);

  return useMemo(() => {
    if (!enabled) return OFF;
    return {
      enabled: true,
      loading: raw === null || (raw.length === 0 && !error),
      error,
      sections,
      activeId: resolvedId,
      active: sections.find((s) => s.id === resolvedId) || null,
      select: setActiveId,
      add: async ({ title, parentId = null }) => {
        const { section } = await call(() => sectionApi.createSection(groupId, fileId, { title, parentId }));
        setActiveId(section.id);
        return section.id;
      },
      rename: (id, title) => patch(id, { title }),
      move: (id, { parentId = null, index = 0 }) => patch(id, { move: { parentId, index } }),
      claim: (id) => patch(id, { ownerId: uid }),
      handOver: (id, to) => patch(id, { ownerId: to }),
      release: (id) => patch(id, { ownerId: null }),
      setStatus: (id, status) => patch(id, { status }),
      setEditors: (id, editorIds) => patch(id, { editorIds }),
      remove: (id) => call(() => sectionApi.deleteSection(groupId, fileId, id)),
    };
  }, [enabled, raw, error, sections, resolvedId, call, patch, groupId, fileId, uid]);
}
