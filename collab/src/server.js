// The Hocuspocus server. Every dependency is passed in, so tests run it with fakes:
//   verifyToken(token) -> decoded Firebase ID token ({ uid, role? }), throws when invalid
//   loadRole(uid)      -> users/{uid}.role mirror for accounts without the claim (or null)
//   loadGroup(groupId), loadFile(groupId, fileId) -> Firestore data or null
//   loadSection(groupId, fileId, sectionId) -> the section's Firestore data or null (PEER-32)
//   hasSections(groupId, fileId) -> true once the file is split into sections
//   watchSection(groupId, fileId, sectionId, onData) -> stop(); onData(data or null) on every change
//   storage            -> { load(name), store(name, state), authors?: { load, save } } (storage.js)
import { Hocuspocus, OutgoingMessage } from '@hocuspocus/server';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { canWriteSection, deadlineMs, decideAccess, documentName, parseDocumentName } from './access.js';
import { SEEDING_TYPE, createSeedCoordinator } from './seed.js';
import { createCollabMetrics } from './metrics.js';
import { RESTORED_TYPE, createAuthorRegistry } from './authors.js';

// The editor's Yjs fragment (src/collab/collab.js COLLAB_FIELD; y-prosemirror).
export const FIELD = 'default';
const MAX_TIMER_MS = 2 ** 31 - 1; // setTimeout's limit, about 24 days
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

/** Where a section's text was kept before sections had their own documents (src/collab/tabs.js). */
export function legacyFragmentName(sectionId) {
  return sectionId === FIELD ? FIELD : `tab:${sectionId}`;
}

export function createCollabServer({
  verifyToken,
  loadRole = async () => null,
  loadGroup,
  loadFile,
  loadSection = async () => null,
  hasSections = async () => false,
  watchSection = () => () => {},
  storage,
  port = 1234,
  address = '0.0.0.0',
  debounce = 2000,
  // Ping timeout for idle connections (Hocuspocus default 30 s).
  timeout = 30_000,
  log = console,
  quiet = true,
  metrics = createCollabMetrics(),
}) {
  const seeds = createSeedCoordinator();
  // Who wrote with which client id (PEER-40). Storage without it keeps nothing.
  const authors = createAuthorRegistry(storage.authors || { load: async () => null, save: async () => {} }, { log });
  const deadlineTimers = new Map(); // connection -> timer
  const closed = new WeakSet(); // connections the deadline made read-only for good
  // Open section documents: name -> { stop, connections: Map(connection -> uid) }. A change of
  // owner or editors in Firestore takes effect on open connections straight away.
  const sectionWatchers = new Map();
  // Files being handed in (PEER-34): "groupId:fileId" -> Map(connection -> the access it would
  // have otherwise). While frozen every connection to the file is read-only, so the text the
  // server reads for the submission is the text that is handed in.
  const frozen = new Map();
  const fileKey = (target) => `${target.groupId}:${target.fileId}`;

  /** Give a connection its access, or note it for later while its file is frozen. */
  function setAccess(connection, target, readOnly) {
    const held = target && frozen.get(fileKey(target));
    if (held) {
      held.set(connection, readOnly);
      connection.readOnly = true;
    } else {
      connection.readOnly = readOnly;
    }
  }

  function applySection(watcher, section) {
    for (const [connection, uid] of watcher.connections) {
      setAccess(connection, parseDocumentName(connection.document?.name), closed.has(connection) || !canWriteSection(uid, section));
    }
  }

  /** Every open connection to one file's documents (the whole-file one and its sections). */
  function connectionsOf(groupId, fileId) {
    const out = [];
    for (const document of server.documents.values()) {
      const target = parseDocumentName(document.name);
      if (target?.groupId === groupId && target.fileId === fileId) out.push(...document.getConnections());
    }
    return out;
  }

  function watchConnection(name, target, connection, uid) {
    let watcher = sectionWatchers.get(name);
    if (!watcher) {
      watcher = { connections: new Map(), stop: () => {} };
      sectionWatchers.set(name, watcher);
      const w = watcher;
      w.stop = watchSection(target.groupId, target.fileId, target.sectionId, (section) => applySection(w, section));
    }
    watcher.connections.set(connection, uid);
  }

  function unwatchConnection(name, matches) {
    const watcher = sectionWatchers.get(name);
    if (!watcher) return;
    for (const connection of watcher.connections.keys()) if (matches(connection)) watcher.connections.delete(connection);
    if (watcher.connections.size) return;
    watcher.stop();
    sectionWatchers.delete(name);
  }

  /**
   * A section document with nothing stored yet gets its text from the whole-file document,
   * where document tabs kept it before (one fragment per tab). Stored at once, so every client
   * gets the same copy. Returns true when the whole-file document had any state, so the old
   * Firestore HTML must not be seeded on top.
   */
  async function copyFromWholeFile(name, target, document) {
    const old = await storage.load(documentName(target.groupId, target.fileId));
    if (!old || !old.byteLength) return false;
    const source = new Y.Doc();
    Y.applyUpdate(source, old);
    const from = source.getXmlFragment(legacyFragmentName(target.sectionId));
    if (from.length) {
      document.transact(() => {
        document.getXmlFragment(FIELD).insert(0, from.toArray().map((node) => node.clone()));
      });
      await storage.store(name, Y.encodeStateAsUpdate(document));
    }
    source.destroy();
    return true;
  }

  /**
   * Make an open connection read-only when the deadline passes. The group is read again at that
   * moment, so an extension given meanwhile is respected. Firestore being down closes it too:
   * firestore.rules would refuse the text anyway.
   */
  function closeAtDeadline(connection, groupId, atMs) {
    if (atMs === Infinity) return;
    const wait = Math.min(Math.max(atMs - Date.now(), 0), MAX_TIMER_MS);
    const timer = setTimeout(async () => {
      const group = await loadGroup(groupId).catch(() => null);
      if (!deadlineTimers.has(connection)) return; // disconnected meanwhile
      const latest = group ? deadlineMs(group) : atMs;
      if (Date.now() < latest) return closeAtDeadline(connection, groupId, latest);
      deadlineTimers.delete(connection);
      closed.add(connection);
      setAccess(connection, parseDocumentName(connection.document?.name), true);
    }, wait);
    timer.unref?.();
    deadlineTimers.set(connection, timer);
  }

  const server = new Hocuspocus({
    name: 'peerlytics-collab',
    port,
    address,
    debounce,
    timeout,
    quiet,
    stopOnSignals: false,

    async onRequest({ request, response }) {
      const path = (request.url || '').split('?')[0];
      if (path === '/health') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ ok: true, service: 'peerlytics-collab' }));
      } else if (path === '/metrics') {
        const token = process.env.METRICS_TOKEN;
        if (token && request.headers.authorization !== `Bearer ${token}`) {
          response.writeHead(401);
          response.end();
        } else {
          response.writeHead(200, { 'Content-Type': metrics.registry.contentType });
          response.end(await metrics.registry.metrics());
        }
      } else {
        response.writeHead(404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: 'Not found' }));
      }
      // A rejection with no error stops Hocuspocus's default "OK" response.
      throw null;
    },

    async onAuthenticate({ token, documentName, connection }) {
      const target = parseDocumentName(documentName);
      if (!target) {
        metrics.refused.inc({ reason: 'BAD_DOCUMENT' });
        throw new Error('BAD_DOCUMENT');
      }

      let decoded;
      try {
        decoded = await verifyToken(token);
      } catch {
        metrics.refused.inc({ reason: 'TOKEN_INVALID' });
        throw new Error('TOKEN_INVALID');
      }
      const uid = decoded?.uid;
      const role = decoded?.role ?? (uid ? await loadRole(uid) : null);
      const [group, file] = await Promise.all([loadGroup(target.groupId), loadFile(target.groupId, target.fileId)]);

      const section = target.sectionId ? await loadSection(target.groupId, target.fileId, target.sectionId) : null;

      let decision = decideAccess({ uid, role, group, file });
      if (decision.allow && target.sectionId && !section) decision = { allow: false, reason: 'NO_SECTION' };
      if (!decision.allow) {
        log.info?.(`[collab] refused uid=${uid ?? 'none'} doc=${documentName} reason=${decision.reason}`);
        metrics.refused.inc({ reason: decision.reason });
        throw new Error(decision.reason);
      }
      // The deadline, a submission or the lock close everything; a section is also closed to
      // people who are neither its owner nor its editors. Once a file has sections, its
      // whole-file document is only the old copy, kept read-only.
      const closedForAll = decision.readOnly;
      const readOnly = target.sectionId
        ? closedForAll || !canWriteSection(uid, section)
        : closedForAll || (await hasSections(target.groupId, target.fileId));
      // A file being handed in takes no edits, also from people who join meanwhile (connected()).
      connection.readOnly = readOnly || frozen.has(fileKey(target));
      return { uid, role, readOnly, closedForAll, deadlineMs: deadlineMs(group) };
    },

    async onLoadDocument({ documentName: name, document }) {
      metrics.documents.inc();
      await authors.open(name);
      const state = await storage.load(name);
      if (state && state.byteLength) {
        Y.applyUpdate(document, state);
        return document;
      }
      const target = parseDocumentName(name);
      if (!target?.sectionId) {
        seeds.markEmpty(name);
        return document;
      }
      // Only the first section can hold text from before live editing (documents/{fileId}).
      const hadWholeFile = await copyFromWholeFile(name, target, document);
      if (!hadWholeFile && target.sectionId === FIELD) seeds.markEmpty(name);
      return document;
    },

    async connected({ documentName: name, connectionInstance, context }) {
      metrics.connections.inc();
      metrics.active.inc();
      const target = parseDocumentName(name);
      frozen.get(fileKey(target))?.set(connectionInstance, Boolean(context?.readOnly));
      if (context?.closedForAll) return;
      if (target.sectionId) watchConnection(name, target, connectionInstance, context?.uid);
      closeAtDeadline(connectionInstance, target.groupId, context?.deadlineMs ?? Infinity);
      seeds.offer(name, connectionInstance);
    },

    async onDisconnect({ documentName, document, socketId }) {
      metrics.active.dec();
      const leaving = (connection) => connection.socketId === socketId && connection.document === document;
      for (const [connection, timer] of deadlineTimers) {
        if (!leaving(connection)) continue;
        clearTimeout(timer);
        deadlineTimers.delete(connection);
      }
      unwatchConnection(documentName, leaving);
      seeds.released(documentName, socketId, {
        isEmpty: document.isEmpty(FIELD),
        connections: document.getConnections().filter((c) => c.socketId !== socketId),
      });
    },

    // The client asked to seed says its next change is the copy of older text (PEER-40).
    async onStateless({ connection, documentName: name, payload }) {
      let message;
      try {
        message = JSON.parse(payload);
      } catch {
        return;
      }
      if (message?.type === SEEDING_TYPE && !connection.readOnly) seeds.seeding(name, connection.socketId);
      // Text put back from an earlier version (PEER-50), sent right after it on the same socket.
      if (message?.type === RESTORED_TYPE && !connection.readOnly) {
        const structs = connection.document.store.clients.get(message.client) || [];
        authors.restored(name, connection.context?.uid, message.client, message.ranges, (from, to) => {
          let n = 0;
          for (const s of structs) if (typeof s.content?.str === 'string') n += Math.max(0, Math.min(to, s.id.clock + s.length) - Math.max(from, s.id.clock));
          return n;
        });
      }
    },

    // A change from a connection: note which account wrote with which client id (authors.js).
    // Read-only connections never get here; their changes are refused before they apply.
    async onChange({ documentName: name, update, context, socketId }) {
      if (!context?.uid || !update) return;
      authors.record(name, context.uid, update, { seed: seeds.takeSeedChange(name, socketId) });
    },

    async onStoreDocument({ documentName, document }) {
      try {
        await authors.flush(documentName);
        await storage.store(documentName, Y.encodeStateAsUpdate(document));
      } catch (err) {
        metrics.storeErrors.inc();
        log.error?.(`[collab] could not store ${documentName}: ${err.message}`);
        throw err;
      }
    },

    async afterUnloadDocument({ documentName }) {
      metrics.documents.dec();
      seeds.forget(documentName);
      authors.forget(documentName);
    },
  });

  let attached = null;

  return {
    instance: server,
    seeds,
    /**
     * Serve live editing from an existing HTTP server (the API's, backend/src/collab/attach.js)
     * at `path`, instead of listen() on a port of its own. Other WebSocket paths are refused.
     */
    attach(httpServer, { path = '/collab' } = {}) {
      const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
      wss.on('connection', (ws, request) => {
        // Without a listener, one broken socket would crash the whole API.
        ws.on('error', (err) => log.error?.(`[collab] socket error: ${err.message}`));
        server.handleConnection(ws, request);
      });
      const onUpgrade = (request, socket, head) => {
        const pathname = (request.url || '').split('?')[0].replace(/\/+$/, '');
        if (pathname !== path) {
          socket.destroy();
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
      };
      httpServer.on('upgrade', onUpgrade);
      attached = { httpServer, wss, onUpgrade };
    },
    /**
     * Stop all edits to one file while it is handed in. Returns
     *   thaw(): the submission was refused; everyone gets their access back, and editors whose
     *           edits were refused meanwhile are asked for them again (a Yjs sync step 1), so
     *           nothing they typed is lost and later edits don't get stuck behind it;
     *   seal(): it was handed in; the connections stay read-only for good.
     * A file already frozen gets a handle that does nothing: the first freeze decides.
     */
    freezeFile(groupId, fileId) {
      const key = fileKey({ groupId, fileId });
      if (frozen.has(key)) return { thaw() {}, seal() {} };
      const held = new Map();
      for (const connection of connectionsOf(groupId, fileId)) {
        held.set(connection, connection.readOnly);
        connection.readOnly = true;
      }
      frozen.set(key, held);
      let done = false;
      return {
        thaw() {
          if (done) return;
          done = true;
          frozen.delete(key);
          for (const [connection, readOnly] of held) {
            connection.readOnly = closed.has(connection) || readOnly;
            const { document } = connection;
            if (connection.readOnly || !document?.hasConnection?.(connection)) continue;
            connection.send(new OutgoingMessage(document.name).createSyncMessage().writeFirstSyncStepFor(document).toUint8Array());
          }
        },
        seal() {
          if (done) return;
          done = true;
          frozen.delete(key);
          for (const connection of held.keys()) {
            closed.add(connection);
            connection.readOnly = true;
          }
        },
      };
    },
    /** Who wrote with which client id in a document (authors.js): { clientId: { uid, ... } }. */
    readAuthors: (name) => authors.read(name),
    /** A document's latest state: from memory while it is open, else as stored. Uint8Array or null. */
    async readDocument(name) {
      const open = server.documents.get(name);
      if (open) return Y.encodeStateAsUpdate(open);
      return storage.load(name);
    },
    async listen() {
      await server.listen(null, null, { maxPayload: MAX_MESSAGE_BYTES });
      return server;
    },
    get port() {
      return server.address.port;
    },
    async destroy() {
      for (const timer of deadlineTimers.values()) clearTimeout(timer);
      deadlineTimers.clear();
      for (const watcher of sectionWatchers.values()) watcher.stop();
      sectionWatchers.clear();
      if (attached) {
        attached.httpServer.off('upgrade', attached.onUpgrade);
        attached.wss.close();
        attached = null;
      }
      // Stores every open document before it returns.
      await server.destroy();
    },
  };
}
