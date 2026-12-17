// PEER-43: push notifications on this device, behind the push_enabled flag and only when
// VITE_FIREBASE_VAPID_KEY is set (Firebase console > Cloud Messaging > Web Push certificates).
// The device's FCM token is kept in users/{uid}/fcmTokens/{token}, which only its owner can
// read or write (firestore.rules); the API sends copies of new notices to it
// (backend/src/notifications/push.js). Turning it off deletes the token.
import { getFirebaseApp } from '../firebase/config';
import { deleteFcmToken, saveFcmToken } from '../firebase/firestoreService';

export { PUSH_REASONS, pushUnavailableReason, systemHint, unblockSteps } from './pushSupport';

const SW_URL = '/push-sw.js';
const STORE_KEY = 'peerlytics-push-token';

export const storedToken = () => {
  try { return localStorage.getItem(STORE_KEY); } catch { return null; }
};

export async function enablePush(uid, vapidKey) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw Object.assign(new Error('Notifications were not allowed.'), { code: permission === 'denied' ? 'push/denied' : 'push/dismissed' });
  const registration = await navigator.serviceWorker.register(SW_URL);
  const { getMessaging, getToken } = await import('firebase/messaging');
  const token = await getToken(getMessaging(getFirebaseApp()), { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error('No push token was given.');
  await saveFcmToken(uid, token);
  try { localStorage.setItem(STORE_KEY, token); } catch { /* private mode */ }
  return token;
}

export async function disablePush(uid) {
  const token = storedToken();
  if (token) await deleteFcmToken(uid, token).catch(() => {});
  try {
    const { getMessaging, deleteToken } = await import('firebase/messaging');
    await deleteToken(getMessaging(getFirebaseApp()));
  } catch {
    // Already gone, or messaging never started here.
  }
  try { localStorage.removeItem(STORE_KEY); } catch { /* private mode */ }
}
