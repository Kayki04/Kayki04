/* Service worker do Partz: guarda o app para abrir rápido e funcionar com internet ruim.
   Mude VERSION a cada publicação para os celulares pegarem a versão nova. */
const VERSION = 'partz-v20';
const SHELL = ['./', 'index.html', 'app.js', 'firebase-config.js', 'cloud.js', 'cloud-sync.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Aviso de pedido com o app fechado (enviado pelo Worker /api/notify via Firebase Cloud Messaging)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { notification: { title: 'Partz', body: e.data ? e.data.text() : '' } }; }
  const n = d.notification || {}, data = d.data || {};
  const title = n.title || data.title || 'Partz', link = (d.fcmOptions && d.fcmOptions.link) || data.link || '/';
  e.waitUntil(self.registration.showNotification(title, { body: n.body || data.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: n.tag || data.tag || 'partz', renotify: true, requireInteraction: true, vibrate: [250, 120, 250, 120, 400], data: { link } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.location.origin));
    if (c) { c.navigate(link).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(link);
  }));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // Firebase (gstatic) também fica guardado para abrir sem internet; fontes do Google: cache primeiro
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host) || (url.host === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'))) e.respondWith(caches.open(VERSION).then(c => c.match(req).then(r => r || fetch(req).then(n => { c.put(req, n.clone()); return n; }))));
    return;
  }
  // app: rede primeiro (pega atualização), cache se estiver sem internet
  e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
