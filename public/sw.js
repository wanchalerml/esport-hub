// Service worker (#esport-instant): app shell ในเครื่อง + หน้าแอปของผู้ใช้แบบ "เห็นทันทีแล้วค่อยอัปเดต"
// - ไฟล์ static ของ Next (มี hash) = cache-first ถาวร (จำกัดจำนวน) → เปิดแอปไม่ต้องรอเซิร์ฟเวอร์
// - หน้า 4 แท็บ + ห้องแชท (HTML) = แยก cache ตามผู้ใช้ (x-arena-u = hash ของ session ไม่ใช่ข้อมูลส่วนตัว)
//   เสิร์ฟจากเครื่องทันที → โหลดของใหม่เบื้องหลัง → บอกแอปให้ refresh ข้อมูลจริง
// - ไม่ cache API/ไฟล์แนบ/เสียง · ออกจากระบบ/session หมด/เปลี่ยนผู้ใช้ = ล้าง cache ของผู้ใช้ทั้งหมด
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
// v2 (#esport-logo-rrevx): ไอคอนชื่อเดิมแต่เปลี่ยนเป็นโลโก้ใหม่ → เปลี่ยนชื่อ cache ให้ activate ลบของเก่า
const STATIC = "static-v2";
const STATIC_MAX = 400;
const PAGES = "arena-pages-v2"; // v2 (#chat-light): ทิ้งหน้าเก่าที่ผูก CSS มืดตามเครื่อง · เนื้อหาของผู้ใช้ที่ล็อกอินอยู่ (มี tag ผู้ใช้ใน meta)
const PAGES_MAX = 40;
const META = "arena-meta";
// #android-share-fallback: ภาพที่แชร์เข้าแอป (เมนูแชร์ของ Android) รอหน้า /share หยิบไปส่ง · เก็บแค่ชุดล่าสุด ไม่ส่งออกไปไหนเอง
const SHARE = "arena-share-inbox";
const SHARE_MAX_FILES = 4;
const SHARE_MAX_BYTES = 25 * 1024 * 1024;
// #arena-chat-same-origin: แชททั้งแอปอยู่ใต้ /chat (arena.aaiixz.com/chat/* · app.aaiixz.com/chat/*)
const B = "/chat";
// hash ไอคอน (scripts/make-icons.py เขียนให้) → ลิงก์ไอคอนแจ้งเตือนใหม่ทุกครั้งที่เปลี่ยนโลโก้
const ICON_V = "f503d634";
const TAB_PATHS = ["/home", "/friends", "/timeline", "/settings"].map((p) => B + p);
const OFFLINE_HTML =
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Offline</title><body style="font-family:system-ui;padding:24px;background:#F4F6FA;color:#0A1020">' +
  "<h1>ออฟไลน์ / Offline</h1><p>ไม่มีอินเทอร์เน็ต ลองใหม่อีกครั้ง<br>No connection. Please try again.</p></body>";

function isPage(path) {
  return TAB_PATHS.includes(path) || /^\/chat\/c\/[^/]+$/.test(path);
}

async function metaGet(key, def) {
  try {
    const r = await (await caches.open(META)).match("/__" + key);
    return r ? await r.json() : def;
  } catch (_) {
    return def;
  }
}
async function metaSet(key, val) {
  try {
    await (await caches.open(META)).put("/__" + key, new Response(JSON.stringify(val), { headers: { "Content-Type": "application/json" } }));
  } catch (_) {
    // พื้นที่เต็ม = ข้าม
  }
}

/** ล้างเนื้อหาของผู้ใช้ทั้งหมด (ไม่แตะไฟล์ static/เลขบนไอคอน) */
async function wipeUser() {
  await caches.delete(PAGES);
  await caches.delete(SHARE);
  await metaSet("user", null);
}

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]); // เก่าสุดก่อน (ลำดับตามที่ใส่)
}

async function notify(msg) {
  for (const w of await self.clients.matchAll({ type: "window" })) w.postMessage(msg);
}

/**
 * #sw-expired-wipe: ส่งถึงหน้าที่เพิ่งเปิดจากเครื่อง (resultingClientId) — ตอนนั้นแอปอาจยังไม่ติดตัวฟัง (ข้อความหาย = ค้างหน้าเก่า)
 * จึงส่งตรง + เก็บไว้ให้หน้าเดิมมาถามเองตอนพร้อม ("hello" จาก RegisterSW) · เก็บไม่เกิน 20 รายการ
 */
async function tellPage(id, msg) {
  if (!id) return notify(msg);
  const box = (await metaGet("pending", {})) || {};
  box[id] = msg;
  const ids = Object.keys(box);
  for (const k of ids.slice(0, Math.max(0, ids.length - 20))) delete box[k];
  await metaSet("pending", box);
  const w = await self.clients.get(id);
  if (w) w.postMessage(msg);
}

/**
 * #sw-expired-wipe: Next redirect หลังเริ่ม stream (loading.tsx) = หน้า 200 ที่มี <meta id="__next-page-redirect" http-equiv="refresh" content="N;url=…">
 * คืน pathname ปลายทาง ("" = อ่านไม่ได้) · ไม่มีแท็ก = null
 * จับจากแท็ก meta จริงเท่านั้น — ข้อความผู้ใช้ใน HTML ถูก escape เป็น &lt; และใน payload ของ RSC เป็น \u003c เสมอ จึงไม่กลายเป็นแท็ก
 * (ห้ามค้น NEXT_REDIRECT หรือ /login ลอย ๆ: ข้อความแชทมีคำนั้นได้ → ล้าง cache ผิด)
 */
function pageRedirect(html) {
  const tag = html.match(/<meta\b[^>]*\bid="__next-page-redirect"[^>]*>/);
  if (!tag) return null;
  const to = tag[0].match(/\bcontent="[^"]*?url=([^"]*)"/i);
  if (!to) return "";
  try {
    return new URL(to[1].replace(/&amp;/g, "&"), self.location.origin).pathname;
  } catch (_) {
    return "";
  }
}

/** โหลดหน้าจากเซิร์ฟเวอร์แล้วเก็บไว้ (ถ้าเป็นผู้ใช้คนเดิม) · คืน response จริง */
async function fetchPage(req, key) {
  const res = await fetch(req);
  const tag = res.headers.get("x-arena-u");
  const ctype = res.headers.get("content-type") || "";
  if (res.type === "opaqueredirect" || res.redirected || res.status === 401 || res.status === 403) {
    // session หมด/ถูกระงับ/ไปหน้า login → ไม่เหลือข้อมูลเก่าในเครื่อง
    await wipeUser();
    return { res, changed: true, gone: true };
  }
  if (!res.ok || !ctype.includes("text/html")) return { res, changed: false };
  const body = await res.clone().text();
  // #sw-expired-wipe: cookie ยังอยู่แต่ session หมด → requirePage() เด้งหลัง stream (200 + meta) · ใช้ทั้งเปิดหน้าและ warm
  const to = pageRedirect(body);
  if (to !== null) {
    if (to === B + "/login") {
      await wipeUser(); // ไป login = ไม่มีผู้ใช้ในเครื่อง (เหมือน redirected)
      return { res, changed: true, gone: true };
    }
    return { res, changed: false }; // /onboarding /consent ฯลฯ = แค่ไม่เก็บหน้าเด้ง
  }
  if (!tag) return { res, changed: false };
  const cur = await metaGet("user", null);
  if (cur !== tag) {
    await caches.delete(PAGES);
    await metaSet("user", tag);
  }
  const c = await caches.open(PAGES);
  const old = await c.match(key);
  const prev = old ? await old.text() : null;
  await c.delete(key); // ย้ายไปท้าย = ใช้ล่าสุด
  await c.put(key, new Response(body, { headers: { "Content-Type": ctype, "x-arena-u": tag, "x-arena-at": String(Date.now()) } }));
  await trim(PAGES, PAGES_MAX);
  return { res, changed: prev !== null && stripVolatile(prev) !== stripVolatile(body) };
}

/** ส่วนที่เปลี่ยนทุกครั้ง (nonce/เวลา build) ไม่นับว่า "เนื้อหาเปลี่ยน" */
function stripVolatile(html) {
  return html.replace(/nonce="[^"]*"/g, "").replace(/"b":"[^"]*"/g, "");
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC, PAGES, META, SHARE].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** share_target (POST multipart): เก็บภาพไว้ในเครื่อง → ไปหน้า /share?inbox= (หน้านั้นย่อรูปแล้วส่งเข้าห้อง) */
async function shareIn(req) {
  const q = new URLSearchParams();
  try {
    const fd = await req.formData();
    for (const k of ["title", "text", "url"]) {
      const v = fd.get(k);
      if (typeof v === "string" && v) q.set(k, v.slice(0, 2000));
    }
    const c = await caches.open(SHARE);
    for (const k of await c.keys()) await c.delete(k);
    const id = Math.random().toString(36).slice(2, 10);
    let n = 0;
    for (const f of fd.getAll("media")) {
      if (n >= SHARE_MAX_FILES || typeof f === "string" || !/^image\//.test(f.type) || f.size > SHARE_MAX_BYTES) continue;
      const at = String(f.lastModified || Date.now());
      await c.put(B + "/__share/" + id + "/" + n++, new Response(f, { headers: { "Content-Type": f.type, "X-At": at } }));
    }
    if (n) q.set("inbox", id);
  } catch (_) {
    q.set("shareErr", "1");
  }
  return Response.redirect(self.location.origin + B + "/share" + (q.size ? "?" + q : ""), 303);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method === "POST" && new URL(req.url).pathname === B + "/share-in") {
    e.respondWith(shareIn(req));
    return;
  }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // ไฟล์ที่มีเวอร์ชัน/ไม่เปลี่ยน: JS/CSS ของ build · ไอคอน · สติกเกอร์ · ปกเกม (ภาพสาธารณะ ไม่ใช่ข้อมูลผู้ใช้)
  if (/^\/chat\/(_next\/static|icons|stickers|games)\//.test(url.pathname)) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
          await c.put(req, res.clone());
          trim(STATIC, STATIC_MAX).catch(() => {});
        }
        return res;
      }),
    );
    return;
  }
  if (req.mode !== "navigate") return;
  if (url.pathname === B + "/login") e.waitUntil(wipeUser()); // หน้าเข้าสู่ระบบ = ไม่มีผู้ใช้ในเครื่อง
  if (!isPage(url.pathname)) {
    e.respondWith(fetch(req).catch(() => offline()));
    return;
  }
  const key = url.origin + url.pathname; // ไม่รวม query (?answer= ฯลฯ ใช้หน้าเดียวกัน)
  e.respondWith(
    (async () => {
      const user = await metaGet("user", null);
      const hit = user ? await (await caches.open(PAGES)).match(key) : null;
      const net = fetchPage(req, key);
      if (hit && hit.headers.get("x-arena-u") === user) {
        // เห็นทันทีจากเครื่อง → ของใหม่มาแล้วบอกแอป (เปลี่ยน = refresh ข้อมูล · ผู้ใช้หมด = โหลดใหม่ไป login)
        const page = e.resultingClientId;
        e.waitUntil(
          net
            .then((r) => {
              if (r.gone) return tellPage(page, { t: "sw-reload" });
              if (r.changed) return tellPage(page, { t: "sw-fresh", path: url.pathname });
            })
            .catch(() => {}),
        );
        return hit;
      }
      try {
        return (await net).res;
      } catch (_) {
        return offline();
      }
    })(),
  );
});

function offline() {
  return new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// คำสั่งจากแอป: ล้าง cache ผู้ใช้ (logout/เปลี่ยนภาษา) · เตรียมหน้า 4 แท็บ + ห้องบนสุดไว้ตอนว่าง (แอปเช็ก Wi-Fi/ประหยัดดาต้าแล้ว)
self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.t === "wipe") e.waitUntil(wipeUser());
  // แอปพร้อมฟังแล้ว → ส่งข้อความที่ค้างของหน้านี้ (ถ้ามี) แล้วลบทิ้ง
  if (m.t === "hello" && e.source && e.source.id) {
    const src = e.source;
    e.waitUntil(
      (async () => {
        const box = (await metaGet("pending", {})) || {};
        const msg = box[src.id];
        if (!msg) return;
        delete box[src.id];
        await metaSet("pending", box);
        src.postMessage(msg);
      })(),
    );
  }
  if (m.t === "warm" && Array.isArray(m.paths)) {
    e.waitUntil(
      (async () => {
        const user = await metaGet("user", null);
        if (!user) return;
        const c = await caches.open(PAGES);
        for (const p of m.paths.slice(0, 10)) {
          if (typeof p !== "string" || !isPage(p)) continue;
          const key = self.location.origin + p;
          const hit = await c.match(key);
          if (hit && Date.now() - Number(hit.headers.get("x-arena-at") || 0) < 30 * 60_000) continue; // สดอยู่ ไม่ยิงซ้ำ (ประหยัดโควตา)
          try {
            await fetchPage(new Request(key, { credentials: "same-origin", redirect: "manual" }), key);
          } catch (_) {
            return; // เน็ตหลุด = หยุด
          }
        }
      })(),
    );
  }
  if (m.t === "version" && e.source) e.source.postMessage({ t: "sw-version", v: VERSION });
});

// ───── แจ้งเตือน push (#esport-discordlike PR-A) — ไม่แสดงรูปจากข้อความ · ซ่อนข้อความบนจอล็อกได้ (server ส่ง hidden) ─────
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (_) {
    d = {};
  }
  const url = typeof d.url === "string" && (d.url.startsWith("/") || d.url.startsWith(self.location.origin + "/")) ? d.url : B + "/home";
  // สายเข้า (#esport-ring-groupcall): ค้างจนกด · สั่นแบบโทรเข้า · ปุ่มรับ/ปฏิเสธ (Android/คอม) · iPhone แสดงแจ้งเตือนปกติ
  const call = d.kind === "call";
  const opts = {
    body: d.body || "",
    tag: d.tag || url,
    renotify: d.kind !== "call_end",
    // #notify-look: รูปคนส่ง (ของเรา หรือรูป Google ที่เจ้าตัวเลือก) · ไม่มี/ที่อื่น = โลโก้
    icon: typeof d.icon === "string" && (d.icon.startsWith(B + "/") || d.icon.startsWith("https://lh3.googleusercontent.com/")) ? d.icon : B + "/icons/icon-192.png?v=" + ICON_V,
    badge: B + "/icons/badge-96.png?v=" + ICON_V, // A โปร่งใส (Android ใช้เฉพาะรูปร่าง)
    data: {
      url,
      kind: d.kind || null,
      call: d.call && typeof d.call.id === "string" ? { room: String(d.call.room), id: d.call.id } : null,
      // #call-ring-max: ปุ่ม "โทรกลับ" ของแจ้งเตือนพลาดสาย (ลิงก์ในโดเมนเดียวกันเท่านั้น)
      callback: typeof d.callback === "string" && (d.callback.startsWith("/") || d.callback.startsWith(self.location.origin + "/")) ? d.callback : null,
    },
  };
  // #arena-call-push: สายเข้าส่งซ้ำทุก ~5 วิ (tag call-<id> เดิม + renotify = สั่น/ดังทุกครั้ง) จนรับ/ปฏิเสธ/วาง → แทนที่ด้วย "สายที่ไม่ได้รับ"
  if (call) {
    opts.requireInteraction = true;
    // สั่นยาวแบบเสียงเรียก (~10 วิ ต่อรอบ · ส่งซ้ำทุก ~5 วิ จนครบ 45 วิ) · #call-ring-max
    opts.vibrate = [1000, 500, 1000, 500, 1000, 500, 1000, 500, 1000, 500, 1000, 500, 1000];
    const a = d.actions || {};
    opts.actions = [
      { action: "answer", title: a.answer || "✅" },
      { action: "decline", title: a.decline || "❌" },
    ];
  }
  if (d.kind === "call_end") opts.silent = true;
  // พลาดสาย: ปุ่ม "โทรกลับ" (#call-ring-max ⑤)
  if (d.kind === "call_end" && d.ended === "missed" && opts.data.callback) {
    opts.silent = false;
    opts.renotify = true;
    opts.actions = [{ action: "callback", title: (d.actions && d.actions.callback) || "📞" }];
  }
  e.waitUntil(
    (async () => {
      // รับสายแล้ว + เปิดแอปอยู่ = แค่ปิดแจ้งเตือนสายเข้า (ไม่ต้องโชว์ใหม่)
      if (d.kind === "call_end" && d.ended === "answered") {
        const focused = (await self.clients.matchAll({ type: "window" })).some((w) => w.visibilityState === "visible");
        if (focused) {
          for (const n of await self.registration.getNotifications({ tag: opts.tag })) n.close();
          return;
        }
      }
      // สายเข้า + มีหน้าแอปเปิดดูอยู่ในเครื่องนี้ = แอปดังเอง (จอรับสายเต็มจอ) → แจ้งเตือนแบบเงียบ ไม่ดังซ้อน
      if (call && (await self.clients.matchAll({ type: "window" })).some((w) => w.visibilityState === "visible")) opts.silent = true;
      // พลาดสาย = เลขบนไอคอน +1 (แอปตั้งค่าจริงทับเมื่อเปิด)
      if (d.kind === "call_end" && d.ended === "missed") {
        const st = await badgeState();
        if (st.on) {
          st.total = Math.min(999, (st.total || 0) + 1);
          await saveBadge(st);
          if (self.navigator.setAppBadge) await self.navigator.setAppBadge(st.total).catch(() => {});
        }
      }
      if (!d.kind || d.kind === "message") {
        opts.data.rtag = opts.tag; // tag ของห้อง (ใช้ปิดแจ้งเตือนของห้องที่อ่านแล้ว)
        const mid = typeof d.mid === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(d.mid) ? d.mid : null;
        if (mid) {
          // #icon-badge-count-chat: 1 แจ้งเตือนต่อข้อความ (Android นับเลขบนไอคอนจากจำนวนแจ้งเตือนที่ค้าง) · สูงสุด MAX_PER_ROOM/ห้อง ปิดอันเก่าสุด
          opts.tag = `${opts.data.rtag}#${mid}`;
          const same = (await self.registration.getNotifications()).filter((n) => n.data && n.data.rtag === opts.data.rtag && n.tag !== opts.tag);
          same.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
          for (const n of same.slice(0, Math.max(0, same.length - (MAX_PER_ROOM - 1)))) n.close();
        } else {
          // server เก่า (ไม่มี mid) — รวมแจ้งเตือนต่อแชท "(3) …" แทนที่ของเดิม (#esport-app-badge)
          const prev = (await self.registration.getNotifications({ tag: opts.tag })).find((n) => n.data && n.data.count);
          const count = ((prev && prev.data.count) || 0) + 1;
          opts.data.count = count;
          if (count > 1) opts.body = d.hidden ? `(${count})` : `(${count}) ${opts.body}`;
        }
        // เลขบนไอคอน (iPhone/คอม setAppBadge): server ส่งยอดค้างจริงมา = ใช้ค่านั้น · ไม่มี = +1 ต่อจากค่าที่แอปบอกไว้ล่าสุด
        const st = await badgeState();
        if (st.on) {
          st.total = typeof d.badge === "number" && d.badge >= 0 ? Math.min(999, Math.floor(d.badge)) : Math.min(999, (st.total || 0) + 1);
          await saveBadge(st);
          if (self.navigator.setAppBadge) await self.navigator.setAppBadge(st.total).catch(() => {});
        }
      }
      await self.registration.showNotification(d.title || "AaiixZ Chat", opts);
    })(),
  );
});

// #icon-badge-count-chat: แจ้งเตือนข้อความค้างได้สูงสุดต่อห้อง (Android นับเป็นเลขบนไอคอน)
const MAX_PER_ROOM = 5;
// ค่าเลขบนไอคอนล่าสุด (เก็บใน Cache Storage เพราะ service worker ถูกปิด/เปิดใหม่ได้ตลอด)
const BADGE_URL = "/__badge-state";
async function badgeState() {
  try {
    const r = await (await caches.open(META)).match(BADGE_URL);
    return r ? await r.json() : { total: 0, on: true };
  } catch (_) {
    return { total: 0, on: true };
  }
}
async function saveBadge(st) {
  try {
    await (await caches.open(META)).put(BADGE_URL, new Response(JSON.stringify(st), { headers: { "Content-Type": "application/json" } }));
  } catch (_) {
    // ไม่มีพื้นที่ = ข้าม
  }
}
// แอปบอกค่าจริง (จาก realtime) → ตั้งตาม + ปิดแจ้งเตือนของแชทที่อ่านแล้ว
self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.t !== "badge") return;
  e.waitUntil(
    (async () => {
      await saveBadge({ total: m.on ? m.total : 0, on: !!m.on });
      const unread = new Set(m.unread || []);
      for (const n of await self.registration.getNotifications()) {
        const kind = n.data && n.data.kind;
        if ((!kind || kind === "message") && !unread.has((n.data && n.data.rtag) || n.tag)) n.close(); // เปิด/อ่านห้อง = ปิดแจ้งเตือนทุกข้อความของห้องนั้น
      }
    })(),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // ปฏิเสธจากแจ้งเตือน = บอกเซิร์ฟเวอร์จริง (คนโทรเห็นว่าปฏิเสธ · หยุดส่งซ้ำ) · กดตัวแจ้งเตือน/รับ = เปิดห้องแล้วรับสายทันที (?answer=)
  if (e.action === "decline") {
    const c = e.notification.data && e.notification.data.call;
    if (c) e.waitUntil(declineCall(c).catch(() => {}));
    return;
  }
  const data = e.notification.data || {};
  // โทรกลับจากแจ้งเตือนพลาดสาย = เปิดห้องแล้วเริ่มโทรทันที (?callback=voice|video · #call-ring-max)
  const url = (e.action === "callback" && data.callback) || data.url || B + "/home";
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

// ปฏิเสธสายจากแจ้งเตือน (#arena-call-push): ขอ csrf ของ session ก่อน (SW อ่าน cookie ไม่ได้) แล้วเรียก API เดียวกับจอสายเข้า
async function declineCall(c) {
  const s = await (await fetch(B + "/api/auth/session", { credentials: "same-origin", cache: "no-store" })).json();
  if (!s || !s.csrf) return;
  await fetch(B + "/api/calls/decline", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "x-csrf-token": s.csrf },
    body: JSON.stringify({ room: c.room, callId: c.id }),
  });
}
