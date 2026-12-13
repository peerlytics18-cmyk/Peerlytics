// Live editing inside the API (PEER-33): the collab server (collab/src) answers WebSockets at
// /collab on the API's own HTTP server, so Render runs one service, and the website finds it
// at VITE_API_URL's /collab (src/collab/collab.js collabUrl).
//
// It uses the API's Firebase Admin SDK. Without credentials, with COLLAB_ENABLED=false, or when
// collab/'s packages are not installed, live editing stays off with one log line and the API
// starts as usual: the website then keeps the old Firestore sync.
import { getAdmin } from '../auth/firebaseAdmin.js';
import { useLiveServer } from './liveSource.js';

const loadCollab = () =>
  Promise.all([
    import('../../../collab/src/server.js'),
    import('../../../collab/src/loaders.js'),
    import('../../../collab/src/storage.js'),
  ]);

/** Returns the collab server (call its destroy() before exiting), or null when it is off. */
export async function attachCollab(httpServer, { env = process.env, getClients = getAdmin, load = loadCollab, log = console } = {}) {
  if (env.COLLAB_ENABLED === 'false') {
    log.log('COLLAB_ENABLED=false: live editing is off in this process.');
    return null;
  }
  const clients = getClients();
  if (!clients?.auth || !clients?.db) {
    log.warn('⚠ Live editing is off: it needs the Firebase Admin SDK (FIREBASE_SERVICE_ACCOUNT).');
    return null;
  }
  let modules;
  try {
    modules = await load();
  } catch (err) {
    log.warn(`⚠ Live editing is off: the collab code could not load (${err.message}). Run npm ci --prefix collab.`);
    return null;
  }
  const [{ createCollabServer }, { firebaseLoaders }, { createFirestoreStorage }] = modules;
  const collab = createCollabServer({
    ...firebaseLoaders(clients),
    storage: createFirestoreStorage(clients.db),
    debounce: Number(env.COLLAB_DEBOUNCE_MS) || 2000,
  });
  collab.attach(httpServer, { path: '/collab' });
  // Handing in reads and freezes the live documents through it (liveSource.js).
  useLiveServer(collab);
  log.log('✓ Live editing at /collab');
  return collab;
}
