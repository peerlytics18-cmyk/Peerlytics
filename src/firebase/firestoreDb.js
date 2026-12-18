// PEER-56: Firestore on its own, so the sign-in page loads without it (it is most of the
// Firebase code). firestoreService.js is its only user, and it is loaded when first needed.
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { getFirebaseApp } from './config';

let db = null;

export function getFirestoreDb() {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!db) {
    db = getFirestore(app);
    if (import.meta.env.VITE_USE_EMULATORS === 'true') connectFirestoreEmulator(db, '127.0.0.1', 8180);
  }
  return db;
}
