// Deskside Office service worker: makes the app installable and shows a friendly page when the computer is unreachable.
const OFFLINE = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Deskside Office</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101b31;color:#eef2fa;font:16px/1.6 system-ui,sans-serif;text-align:center}
main{max-width:320px;padding:24px}h1{font-size:20px}p{color:#8d9bb8}button{margin-top:12px;padding:12px 20px;border:0;border-radius:12px;background:#ffc845;color:#2a1f05;font-weight:600;font-size:15px}</style></head>
<body><main><h1>ติดต่อคอมไม่ได้</h1><p>เช็กว่าคอมเปิดอยู่ เปิด Deskside Office ไว้ และมือถือต่อ Wi-Fi วงเดียวกันหรือเปิด Tailscale อยู่</p>
<button onclick="location.reload()">ลองใหม่</button></main></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return; // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});

// Push from the office (server.js notifyPhone): show it, and answer a permission request right from the notification.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: e.data ? e.data.text() : 'Deskside Office' }; }
  const opts = { body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, icon: 'icon.png', badge: 'icon.png', data: d, requireInteraction: d.kind === 'permit' || d.kind === 'unlock' };
  if ((d.kind === 'permit' && d.permitId) || (d.kind === 'unlock' && d.unlockId)) opts.actions = [{ action: 'allow', title: d.kind === 'unlock' ? 'ปลดล็อก' : 'อนุญาต' }, { action: 'deny', title: 'ไม่อนุญาต' }];
  e.waitUntil(self.registration.showNotification(d.title || 'Deskside Office', opts));
});
self.addEventListener('notificationclick', (e) => {
  const d = e.notification.data || {};
  e.notification.close();
  if (e.action === 'allow' || e.action === 'deny') {
    e.waitUntil(fetch('/api/push-act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ permitId: d.permitId, unlockId: d.unlockId, token: d.token, allow: e.action === 'allow' }) })
      .then((r) => { if (!r.ok) throw new Error(); })
      .catch(() => self.registration.showNotification('ตอบไม่สำเร็จ', { body: 'คำขอนี้อาจหมดเวลาหรือถูกตอบไปแล้ว เปิดแอปเพื่อดู', icon: 'icon.png', tag: d.tag })));
    return;
  }
  // open the office (or bring it forward) at what the notification is about
  const q = new URLSearchParams({ n: d.kind || '' });
  if (d.agentId) q.set('agent', d.agentId);
  if (d.ticketId) q.set('ticket', d.ticketId);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list[0];
    if (c) { c.postMessage({ t: 'open', kind: d.kind, agentId: d.agentId, ticketId: d.ticketId }); return c.focus(); }
    return self.clients.openWindow('/?' + q);
  }));
});
