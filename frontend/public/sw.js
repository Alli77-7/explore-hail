// Service worker: shows the waiting-list notifications the server pushes ("your turn is close",
// "your turn"), even when the site is closed, and opens the ticket when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = { body: event.data && event.data.text() }; }
  const title = message.title || 'استكشف حائل';
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body: message.body || '',
      tag: message.tag || 'explore-hail-queue',
      renotify: true,
      requireInteraction: true,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [300, 120, 300, 120, 300],
      data: { url: message.url || '/booking' },
    }),
    // An open ticket page refreshes at once instead of waiting for its next check.
    self.clients.matchAll({ type: 'window' }).then(windows => windows.forEach(client => client.postMessage({ type: 'queue-update' }))),
  ]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/booking', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => client.url.startsWith(self.location.origin));
    if (open) return open.navigate(url).then(client => (client || open).focus()).catch(() => open.focus());
    return self.clients.openWindow(url);
  }));
});
