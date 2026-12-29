// Shows the team workspace's alerts on phones and computers. It does nothing else: no pages are stored.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch { n = { title: 'Vernacular', body: 'You have a new message' }; }
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // already looking at the workspace: the app shows it there. Apple turns alerts off for sites that stay
    // quiet like this, so Safari and iPhones always show it.
    const apple = /safari/i.test(navigator.userAgent) && !/chrome|android|edg/i.test(navigator.userAgent);
    const hasOpenWs = open.some((c) => c.url.includes('view=workspace'));
    if (!apple && open.some((c) => c.focused && c.visibilityState === 'visible' && c.url.includes('view=workspace'))) return;
    await self.registration.showNotification(n.title, {
      body: n.body, tag: n.tag, renotify: !!n.ring || (!hasOpenWs && !!n.tag), icon: '/icon-192.png', badge: '/icon-192.png',
      silent: hasOpenWs,
      requireInteraction: !!(n.ring || n.urgent), vibrate: n.ring ? [300, 200, 300, 200, 300] : [120], data: { url: n.url },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/team?view=workspace', self.location.origin);
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.includes('view=workspace'));
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    open.postMessage({ open: url.search });
  })());
});
