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
  blocked: 'Your browser is blocking notifications from Peerlytics. Only you can allow them:',
});

/**
 * PEER-46: how to allow notifications again, in the words of the browser being used. A site can't
 * ask a second time or open these settings itself.
 * @param {{ ua?: string, appWindow?: boolean }} where appWindow: installed, so no address bar
 */
export function unblockSteps({ ua = '', appWindow = false } = {}) {
  const phone = /Android/i.test(ua);
  if (/iPhone|iPad/i.test(ua)) return ['Open the Settings app on this device.', 'Tap Notifications, then Peerlytics.', 'Turn on Allow Notifications.'];
  if (phone && appWindow) return ['Press and hold the Peerlytics icon on your home screen, then tap App info.', 'Tap Notifications and turn them on.', 'Come back here.'];
  if (phone) return ['Tap the icon to the left of the web address.', 'Tap Permissions, then Notifications.', 'Choose Allow, then come back here.'];
  if (/Firefox\//i.test(ua)) return ['Click the crossed-out notification icon to the left of the web address.', 'Click the x beside “Blocked” to clear it.', 'Come back here and click Turn on.'];
  if (/Safari\//i.test(ua) && !/Chrom(e|ium)\/|Edg\//i.test(ua)) return ['In the menu bar, open Safari, then Settings, then Websites.', 'Click Notifications in the list on the left.', 'Set Peerlytics to Allow, then come back here.'];
  if (appWindow) return ['Click the three dots (⋮ or …) at the top of this window.', 'Click App info, then open the site settings or permissions.', 'Set Notifications to Allow, then come back here.'];
  return ['Click the icon just to the left of the web address, at the top of this window.', 'Find Notifications. If it isn’t listed, click Site settings.', 'Set it to Allow, then come back here.'];
}

/** Where the computer itself can hide notifications that the browser is allowed to show. */
export function systemHint(ua = '') {
  if (/Windows/i.test(ua)) return 'Nothing appeared? In Windows, open Settings, System, Notifications. Turn on notifications for your browser and turn off Do not disturb.';
  if (/Macintosh/i.test(ua)) return 'Nothing appeared? On your Mac, open System Settings, Notifications, and allow your browser.';
  return 'Nothing appeared? Check that your device allows notifications from your browser and that Do not disturb is off.';
}
