/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Offline app shell precaching via Workbox (manifest injected by vite-plugin-pwa)
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
clientsClaim();

// Offline SPA navigation fallback: serves cached index.html (with offline.html backup)
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;

  // Never intercept cross-origin or Firebase API calls
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      try {
        return await fetch(event.request);
      } catch {
        const cachedShell = await matchPrecache('index.html');
        if (cachedShell) return cachedShell;
        const offlinePage = await matchPrecache('offline.html');
        if (offlinePage) return offlinePage;
        return new Response('You are offline. Reconnect to load DOIT.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

interface PushPayload {
  title?: string;
  body?: string;
  commitmentId?: string;
  jobId?: string;
  url?: string;
  notification?: { title?: string; body?: string };
  data?: { commitmentId?: string; jobId?: string; url?: string };
}

// Push event handler supporting Firebase Cloud Messaging (FCM) payloads
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: PushPayload = {};
  try {
    payload = event.data.json() as PushPayload;
  } catch {
    payload = { title: 'DOIT Reminder', body: event.data.text() };
  }

  const title = payload.notification?.title || payload.title || 'DOIT — Time to follow through';
  const body =
    payload.notification?.body || payload.body || "You committed to this. Let's get it done.";
  const commitmentId = payload.data?.commitmentId || payload.commitmentId || null;
  const targetUrl =
    payload.data?.url ||
    payload.url ||
    (commitmentId ? `/?commitment=${encodeURIComponent(commitmentId)}&action=start` : '/');

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon/icon-192.png',
      badge: '/icon/icon-192.png',
      tag: commitmentId ? `doit-${commitmentId}` : 'doit-reminder',
      data: { url: targetUrl, commitmentId },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification.data ?? {}) as {
    url?: string;
    commitmentId?: string | null;
    jobId?: string | null;
    snoozeUrl?: string | null;
    snoozeMinutes?: number;
  };

  if (event.action === 'snooze' && data.snoozeUrl && data.jobId) {
    event.waitUntil(
      fetch(data.snoozeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: data.jobId,
          commitmentId: data.commitmentId,
          snoozeMinutes: data.snoozeMinutes ?? 10,
        }),
      }).catch(() => {
        // Offline snooze gracefully ignored
      })
    );
    return;
  }

  const destination = data.url || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ('focus' in client) {
            client.postMessage({
              type: 'DOIT_NOTIFICATION_OPEN',
              url: destination,
              commitmentId: data.commitmentId,
            });
            return client.focus();
          }
        }
        return self.clients.openWindow(destination);
      })
  );
});

self.addEventListener('pushsubscriptionchange', () => {
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      client.postMessage({ type: 'DOIT_PUSH_SUBSCRIPTION_CHANGED' });
    }
  });
});
