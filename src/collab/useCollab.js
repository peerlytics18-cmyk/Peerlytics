// useCollab: connect one workspace file to the collab server (step 2.2, behind yjs_enabled),
// optionally keeping a copy on the device for offline editing (step 3.2, offline_enabled).
//
// status: 'off'         live editing not in use (flag off, not a document, not configured)
//         'connecting'  waiting for content; the editor stays read-only meanwhile
//         'connected'   synced with the server at least once this session
//         'offline'     server not reached yet, editing the copy saved on this device;
//                       changes merge when the connection comes back
//         'unavailable' nothing to edit within CONNECT_TIMEOUT_MS: fall back to the old sync
//         'refused'     the server said no (not a member, not submitted yet, bad token)
// Also: synced (content is loaded, so the editor may edit), online (socket connected),
// unsynced (local changes the server hasn't confirmed). Callers use the live editor only
// while liveCollab(state) is non-null.
import { useEffect, useState } from 'react';
import { HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { collabUrl, cursorColor, documentName } from './collab';
import { openLiveDocument } from './liveDoc';

export { CONNECT_TIMEOUT_MS } from './liveDoc';
const OFF = { status: 'off' };

/**
 * The editor's view of one live document: its state plus { ydoc, provider, user, loadSeedHtml,
 * onSeed, announceSeed, announceRestored }. useSectionDocs builds the same shape for each section.
 */
export function collabObject(handle, { user, loadSeedHtml }) {
  return { ...handle.state, ydoc: handle.ydoc, provider: handle.provider, user, loadSeedHtml, onSeed: handle.onSeed, announceSeed: handle.announceSeed, announceRestored: handle.announceRestored };
}

export function useCollab({ enabled, offline = false, groupId, fileId, user, loadSeedHtml }) {
  const [state, setState] = useState(OFF);
  const url = collabUrl(import.meta.env);
  const uid = user?.uid;
  const name = user?.name || user?.displayName || 'Member';

  useEffect(() => {
    if (!enabled || !groupId || !fileId || !uid || !url) {
      setState(OFF);
      return undefined;
    }
    const websocketProvider = new HocuspocusProviderWebsocket({ url });
    const me = { name, color: cursorColor(uid) };
    let handle = null;
    handle = openLiveDocument({
      websocketProvider,
      name: documentName(groupId, fileId),
      uid,
      offline,
      onState: () => handle && setState(collabObject(handle, { user: me, loadSeedHtml })),
    });
    setState(collabObject(handle, { user: me, loadSeedHtml }));
    return () => {
      handle.destroy();
      websocketProvider.destroy();
    };
    // loadSeedHtml is read once per connection on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, offline, groupId, fileId, uid, name, url]);

  return state;
}

/** The collab object to hand to the editor, or null to use the old sync. */
export function liveCollab(state) {
  return ['connecting', 'connected', 'offline'].includes(state.status) ? state : null;
}
