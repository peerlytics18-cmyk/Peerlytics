// PEER-43: shows Peerlytics push notifications (src/notifications/push.js turns them on per
// device). No Firebase code is loaded here: FCM delivers a standard web push, and this shows
// it and opens its link, which is always an address of this site.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const n = payload.notification || {};
  const link = (payload.data && payload.data.link) || (payload.fcmOptions && payload.fcmOptions.link) || '/dashboard';
  event.waitUntil(
    self.registration.showNotification(n.title || 'Peerlytics', {
      body: n.body || '',
      icon: '/icon-192.png',
      badge: '/favicon-32.png',
      data: { link },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.link) || '/dashboard';
  let url = new URL('/dashboard', self.location.origin).href;
  try {
    const target = new URL(raw, self.location.origin);
    if (target.origin === self.location.origin) url = target.href;
  } catch {
    // keep the dashboard
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(self.location.origin));
      if (open) return open.focus().then(() => open.navigate(url));
      return self.clients.openWindow(url);
    })
  );
});
