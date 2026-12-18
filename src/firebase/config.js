import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Local testing only (docs/firebase-setup.md): VITE_USE_EMULATORS=true points the app at the
// Firebase emulators from firebase.json instead of the real project. Off unless set.
const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';
const EMULATOR_HOST = '127.0.0.1';

let app = null;
let auth = null;

export function isFirebaseConfigured() {
  return Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID);
}

function firebaseApp() {
  if (!app) app = initializeApp(firebaseConfig);
  return app;
}

export function getFirebaseApp() {
  if (!isFirebaseConfigured()) return null;
  return firebaseApp();
}

export function getFirebaseAuth() {
  if (!isFirebaseConfigured()) return null;
  if (!auth) {
    auth = getAuth(firebaseApp());
    if (useEmulators) connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
  }
  return auth;
}

// PEER-56: Firestore is set up in firestoreDb.js, so this file (on the sign-in page) doesn't load it.

