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

// ───── แจ้งเตือน push (#esport-discordlike PR-A) — ไม่แสดงรูปจากข้อความ · ซ่อนข้อความบนจอล็อกได้ (server ส่ง hidden) ─────
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (_) {
    d = {};
  }
  const url = typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/home";
  // สายเข้า (#esport-ring-groupcall): ค้างจนกด · สั่นแบบโทรเข้า · ปุ่มรับ/ปฏิเสธ (Android/คอม) · iPhone แสดงแจ้งเตือนปกติ
  const call = d.kind === "call";
  const opts = {
    body: d.body || "",
    tag: d.tag || url,
    renotify: d.kind !== "call_end",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-48.png",
    data: { url, kind: d.kind || null },
  };
  if (call) {
    opts.requireInteraction = true;
    opts.vibrate = [600, 300, 600, 300, 600, 300, 600, 300, 600];
    opts.actions = [
      { action: "answer", title: "✅" },
      { action: "decline", title: "❌" },
    ];
  }
  if (d.kind === "call_end") opts.silent = true;
  e.waitUntil(self.registration.showNotification(d.title || "AaiixZ Arena", opts));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // ปฏิเสธจากแจ้งเตือน = ปิดเฉย ๆ (คนโทรจะเห็น "ไม่มีผู้รับ" เมื่อหมดเวลา) · กดตัวแจ้งเตือน/รับ = เปิดห้องแล้วรับสายทันที (?answer=)
  if (e.action === "decline") return;
  const url = (e.notification.data && e.notification.data.url) || "/home";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          w.navigate(url).catch(() => {});
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
