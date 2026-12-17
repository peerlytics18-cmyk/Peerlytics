// One live document on the collab server: a Y.Doc, its Hocuspocus provider and, when offline
// editing is on, a copy on the device. useCollab opens one per file; useSectionDocs one per
// section (PEER-32), all over a single WebSocket.
//
// The handle's state (passed to onState on every change):
//   status: 'connecting' | 'connected' | 'offline' | 'unavailable' | 'refused'
//   synced (content loaded, the editor may edit), online (socket up), unsynced (local changes
//   the server hasn't confirmed), reason (why it was refused).
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { getFirebaseAuth } from '../firebase/config';
import { logger } from '../utils/logger';
import { parseServerMessage } from './collab';

export const CONNECT_TIMEOUT_MS = 8000;
export const SEEDING_MESSAGE = JSON.stringify({ type: 'seeding' });

/** The name of a device copy, so it can be thrown away when write access changes. */
export const deviceCopyName = (uid, docName) => `peerlytics:${uid}:${docName}`;

export function openLiveDocument({ websocketProvider, name, uid, offline = false, onState }) {
  let serverSynced = false;
  let localReady = false;
  let pendingSeed = false;
  let destroyed = false;
  const seedListeners = new Set();
  const ydoc = new Y.Doc();
  let state = { status: 'connecting', synced: false, online: false, unsynced: 0 };
  const update = (patch) => {
    if (destroyed) return;
    state = { ...state, ...patch };
    onState?.(state);
  };

  const provider = new HocuspocusProvider({
    websocketProvider,
    name,
    document: ydoc,
    // Called on every (re)connect, so an expired token is refreshed by the SDK.
    token: async () => (await getFirebaseAuth()?.currentUser?.getIdToken()) || '',
    onSynced: () => {
      serverSynced = true;
      update({ status: 'connected', synced: true });
    },
    onStatus: ({ status }) => update({ online: status === 'connected' }),
    onAuthenticationFailed: ({ reason }) => {
      logger.warn('[collab] refused:', reason);
      update({ status: 'refused', reason });
    },
    onStateless: ({ payload }) => {
      if (parseServerMessage(payload)?.type !== 'seed') return;
      if (seedListeners.size) seedListeners.forEach((fn) => fn());
      else pendingSeed = true;
    },
  });
  const onUnsynced = (unsynced) => update({ unsynced });
  provider.on('unsyncedChanges', onUnsynced);

  // Offline: the device copy (IndexedDB). Editing it before the server answers is allowed only
  // when it came from an earlier visit; a first visit needs the server (and its one-time seed),
  // so nothing typed offline can hide the document's existing text.
  const local = offline ? new IndexeddbPersistence(deviceCopyName(uid, name), ydoc) : null;
  local?.on('synced', () => {
    if (serverSynced || ydoc.store.clients.size === 0) return;
    localReady = true;
    update({ status: 'offline', synced: true });
  });

  const timer = setTimeout(() => {
    if (!serverSynced && !localReady) update({ status: 'unavailable' });
  }, CONNECT_TIMEOUT_MS);

  return {
    name,
    ydoc,
    provider,
    get state() {
      return state;
    },
    /** The editor subscribes here; a seed request that came before it is replayed. */
    onSeed(fn) {
      seedListeners.add(fn);
      if (pendingSeed) {
        pendingSeed = false;
        fn();
      }
      return () => seedListeners.delete(fn);
    },
    /**
     * Say that the next change is the one-time copy of older text (PEER-40), so the server
     * doesn't count it as this student's writing. Sent just before it, on the same socket.
     */
    announceSeed() {
      provider.sendStateless(SEEDING_MESSAGE);
    },
    /** Say that text at these clocks of this session was put back from an earlier version (PEER-50). */
    announceRestored(ranges) {
      provider.sendStateless(JSON.stringify({ type: 'restored', client: ydoc.clientID, ranges }));
    },
    /** Close it. `forget`: also delete the device copy (its changes were refused). */
    destroy({ forget = false } = {}) {
      destroyed = true;
      clearTimeout(timer);
      provider.off('unsyncedChanges', onUnsynced);
      provider.destroy();
      if (local) {
        if (forget) local.clearData().catch(() => {});
        else local.destroy();
      }
      ydoc.destroy();
    },
  };
}
