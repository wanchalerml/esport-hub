// Service worker ขั้นต่ำ: ทำให้ติดตั้งเป็นแอปได้ + หน้า offline
// ไม่ cache ข้อมูลแชท/API (ข้อมูลส่วนตัว) — cache เฉพาะไฟล์ static ของ Next
const STATIC = "static-v1";
const OFFLINE_HTML =
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Offline</title><body style="font-family:system-ui;padding:24px;background:#0e1016;color:#eceef5">' +
  "<h1>ออฟไลน์ / Offline</h1><p>ไม่มีอินเทอร์เน็ต ลองใหม่อีกครั้ง<br>No connection. Please try again.</p></body>";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
  }
});
