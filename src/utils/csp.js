// PEER-53: the website's Content Security Policy, in one place. firebase.json carries the live
// one (test/firebase-hosting.test.js checks it is exactly this with the live addresses), and the
// CSP browser check (playwright.csp.config.js) serves the built site with it on the emulators.
//
// What the app loads, and why each address is here:
// - scripts only from the site itself, plus apis.google.com for Google sign-in's popup helper;
// - inline styles, because React's style props and the editor's page setup use them;
// - pictures from the site, data: (pictures in documents) and blob: (files being saved),
//   plus Google account photos;
// - connections to Firebase (Auth, Firestore, Remote Config, Installations, Cloud Messaging),
//   the API and its live-editing WebSocket;
// - frames only for Firebase Auth's own pages (the popup's helper frame) and same-site
//   srcdoc frames used for printing.
export function buildCsp({ api, authDomain, extraConnect = [] }) {
  const apiUrl = new URL(api);
  const ws = `${apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'}//${apiUrl.host}`;
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'", 'https://apis.google.com'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      apiUrl.origin,
      ws,
      'https://*.googleapis.com',
      'https://apis.google.com',
      ...extraConnect,
    ],
    'frame-src': ["'self'", `https://${authDomain}`, 'https://accounts.google.com'],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** The live site's addresses (repo variables VITE_API_URL and VITE_FIREBASE_AUTH_DOMAIN). */
export const LIVE = { api: 'https://peerlytics-api.onrender.com', authDomain: 'peerlytics-4367c.firebaseapp.com' };
