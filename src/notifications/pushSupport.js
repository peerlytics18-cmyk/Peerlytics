// PEER-43: whether this device can be offered push notifications (see push.js).

/** Why push can't be offered here, or null when it can. */
export function pushUnavailableReason({ flag, vapidKey, win = globalThis.window } = {}) {
  if (!flag) return 'off';
  if (!vapidKey) return 'not-configured';
  if (!win || !('Notification' in win) || !('serviceWorker' in (win.navigator || {})) || !('PushManager' in win)) return 'unsupported';
  if (win.Notification.permission === 'denied') return 'blocked';
  return null;
}

export const PUSH_REASONS = Object.freeze({
  off: 'Notifications on devices are turned off for Peerlytics right now. The bell still works.',
  'not-configured': 'Push notifications are not set up for this site yet.',
  unsupported: 'This browser cannot show push notifications. On an iPhone, add Peerlytics to the Home Screen first.',
  blocked: 'Notifications are blocked for this site. Allow them in the browser settings, then try again.',
});
