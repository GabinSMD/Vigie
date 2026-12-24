/* Service worker de Vigie : affiche les notifications et ouvre le bon écran (docs/alertes.md).
   Il ne garde rien en cache : l'app se charge toujours depuis le réseau. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    /* Un message illisible s'affiche quand même : les navigateurs exigent une notification à chaque envoi. */
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Vigie', {
      body: message.body || "Quelque chose t'attend.",
      tag: message.tag,
      renotify: Boolean(message.tag),
      icon: 'icone-192.png',
      lang: 'fr',
      data: { path: message.path || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { path } = event.notification.data;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!open) return self.clients.openWindow(`${self.registration.scope}#${path}`);
      await open.focus();
      open.postMessage({ type: 'ouvrir', path });
    })(),
  );
});
