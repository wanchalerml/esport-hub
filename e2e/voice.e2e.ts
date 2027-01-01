/**
 * #esport-voice-msg — อัดจริงด้วยไมค์จำลอง (Chromium) · ส่ง → อีกฝั่งเห็นทันทีและเล่นได้ · ยกเลิก/ล็อก/หมดเวลา/สั้นเกิน
 * + เล่นคลิปทุกชนิด (Opus/WebM · Opus/Ogg · AAC/MP4) ในทุกเบราว์เซอร์ที่บอกว่าเล่นได้ (ตาราง codec พิมพ์ลง log)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/voice";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; callDm: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

let fakeMic: Browser | null = null;
test.afterAll(async () => fakeMic?.close());

/** WebView textZoom (ชุดเดียวกับ e2e/chat-room-fit): ขยายตัวอักษรที่คำนวณได้ โดยไม่ขยายกล่อง */
function textZoom(f: number) {
  if (f === 1) return;
  const orig = new WeakMap<Element, number>();
  const apply = (els: Element[]) => {
    const sizes = els.map((el) => {
      const own = parseFloat(getComputedStyle(el).fontSize);
      const p = el.parentElement;
      if (p && orig.has(p) && Math.abs(own - parseFloat(getComputedStyle(p).fontSize)) < 0.01) return orig.get(p)!;
      return own;
    });
    els.forEach((el, i) => {
      orig.set(el, sizes[i]);
      (el as HTMLElement).style.setProperty("font-size", `${sizes[i] * f}px`, "important");
    });
  };
  const all = (root: Element) => [root, ...root.querySelectorAll("*")].filter((el) => !orig.has(el));
  const start = () => {
    apply(all(document.documentElement));
    new MutationObserver((ms) => {
      const add: Element[] = [];
      for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element) add.push(...all(n));
      if (add.length) apply(add);
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

async function open(b: Browser, who: "nok" | "ton" | "mint", path: string, opts: { locale?: string; explained?: boolean; maxMs?: number; onlyMime?: string; gumDelay?: number; zoom?: number; width?: number } = {}) {
  // Firefox ไม่รู้จักสิทธิ์ชื่อ microphone (ไมค์จำลองใช้เฉพาะ Chromium อยู่แล้ว)
  const mic = b.browserType().name() === "chromium" ? ["microphone"] : [];
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: opts.width ?? 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: mic });
  await ctx.addInitScript(textZoom, opts.zoom ?? 1);
  await ctx.addCookies([{ name: "lang", value: opts.locale ?? "th", url: BASE }]);
  await ctx.addInitScript(
    ({ explained, maxMs, onlyMime, gumDelay }) => {
      // #voice-cancel: จำทุก stream ที่ขอไมค์ (ตรวจว่าไมค์ปิดจริง) · หน่วงไมค์พร้อม (แตะแล้วปล่อยก่อนไมค์พร้อม)
      const w = window as unknown as { __streams: MediaStream[] };
      w.__streams = [];
      const md = navigator.mediaDevices;
      if (md?.getUserMedia) {
        const orig = md.getUserMedia.bind(md);
        md.getUserMedia = async (c) => {
          if (gumDelay) await new Promise((r) => setTimeout(r, gumDelay));
          const st = await orig(c);
          w.__streams.push(st);
          return st;
        };
      }
      // #voice-msg-fail: บังคับชนิดไฟล์ที่ MediaRecorder ใช้ (จำลองเครื่องที่อัด MP4 ได้ เช่น Chrome Android)
      if (onlyMime && typeof MediaRecorder !== "undefined") MediaRecorder.isTypeSupported = (m: string) => m === onlyMime;
      try {
        if (explained) localStorage.setItem("mic-explained", "1");
      } catch {
        // ไม่มี storage
      }
      if (maxMs) (window as unknown as { __voiceMaxMs: number }).__voiceMaxMs = maxMs;
    },
    { explained: opts.explained !== false, maxMs: opts.maxMs ?? 0, onlyMime: opts.onlyMime ?? "", gumDelay: opts.gumDelay ?? 0 },
  );
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
async function inRoom(p: Page) {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
}
async function hold(p: Page, ms: number, move?: { dx: number; dy: number }) {
  const mic = p.locator(".mic-btn");
  const box = (await mic.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  if (move) await p.mouse.move(x + move.dx, y + move.dy, { steps: 8 });
  await p.mouse.up();
}
const bubbles = (p: Page) => p.locator(".msg.mine .voice-bubble").count();
/** ไมค์ปิดจริง: ทุก track ที่เคยเปิด = ended */
const micOff = (p: Page) => p.evaluate(() => (window as unknown as { __streams: MediaStream[] }).__streams.every((s) => s.getTracks().every((t) => t.readyState === "ended")));
const micOpened = (p: Page) => p.evaluate(() => (window as unknown as { __streams: MediaStream[] }).__streams.length);
/** นับคำขออัปโหลดเสียง */
function uploads(p: Page) {
  const n = { v: 0 };
  p.on("request", (r) => r.method() === "POST" && r.url().includes("/api/files") && r.url().includes("voice=1") && n.v++);
  return n;
}
async function micCenter(p: Page) {
  const box = (await p.locator(".mic-btn").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** เสียงออกจริง: คลื่นเสียงเดินหน้า (timeupdate) และไม่มีข้อความผิดพลาด */
async function playsForReal(b: import("@playwright/test").Locator) {
  await expect(b.locator(".voice-wave i.on").first()).toBeVisible({ timeout: 6000 });
  await expect(b.locator(".voice-player[data-error]")).toHaveCount(0);
}

test.describe("อัด/ส่ง (Chromium + ไมค์จำลอง)", () => {
  test.beforeAll(async ({ browserName }) => {
    test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
    fakeMic = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  });

  test("กดค้างอัด → ปล่อยส่ง → อีกฝั่งเห็นในรายการแชททันที (ไอคอนเสียง 0:0x) และเล่นได้", async () => {
    const reader = await open(fakeMic!, "ton", "/home");
    await reader.page.waitForTimeout(1500); // realtime ต่อแล้ว
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    await expect(s.page.locator(".mic-btn")).toBeVisible(); // ช่องว่าง = ปุ่มไมค์แทนปุ่มส่ง
    const before = await bubbles(s.page);
    await hold(s.page, 1800);
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await expect(reader.page.locator(".chatrow:not(.pinned-ai)").first().locator('[data-testid=row-kind][data-kind=voice]')).toContainText("0:0", { timeout: 3000 });
    await s.page.screenshot({ path: `${SHOTS}/sent-384.png` });
    // อีกฝั่งเปิดห้องแล้วเล่น
    await reader.page.goto(`${BASE}${roomPath(data().dm)}`);
    await inRoom(reader.page);
    const b = reader.page.locator(".msg:not(.mine) .voice-bubble").last();
    await expect(b.locator(".voice-unheard")).toBeVisible();
    await b.getByRole("button", { name: "เล่น" }).click();
    await expect(b.getByRole("button", { name: "หยุดชั่วคราว" })).toBeVisible({ timeout: 5000 });
    await playsForReal(b); // #esport-voice-play-bug: เดิมเช็กแค่ไอคอน (ไอคอนเปลี่ยนแม้เล่นไม่ได้)
    await expect(b.locator(".voice-unheard")).toHaveCount(0);
    // ความเร็ว + ถอดเสียง (AI จำลอง)
    await b.locator(".voice-speed").click();
    await expect(b.locator(".voice-speed")).toHaveText("1.5x");
    await b.getByRole("button", { name: "แสดงข้อความ" }).click();
    await expect(b.locator(".voice-transcript")).toContainText("[stt]");
    await reader.page.screenshot({ path: `${SHOTS}/play-384.png` });
    // ผู้ส่งเล่นของตัวเองได้ (ก่อนและหลัง reload)
    const mine = s.page.locator(".msg.mine .voice-bubble").last();
    await mine.getByRole("button", { name: "เล่น" }).click();
    await playsForReal(mine);
    await s.page.reload();
    await inRoom(s.page);
    const mine2 = s.page.locator(".msg.mine .voice-bubble").last();
    await mine2.getByRole("button", { name: "เล่น" }).click();
    await playsForReal(mine2);
    // ออฟไลน์หลัง reload: บอกเหตุผล + ปุ่มลองใหม่ (ไม่ค้างไอคอนหยุด) · กลับมาออนไลน์ → ลองใหม่เล่นได้
    await reader.page.reload();
    await inRoom(reader.page);
    await reader.ctx.setOffline(true);
    const off = reader.page.locator(".msg:not(.mine) .voice-bubble").last();
    await off.getByRole("button", { name: "เล่น" }).click();
    await expect(off.locator(".voice-err")).toContainText("โหลดเสียงไม่สำเร็จ");
    await expect(off.getByRole("button", { name: "เล่น" })).toBeVisible(); // ไอคอนคืนเป็นเล่น
    await expect(off.locator(".voice-time")).not.toHaveText("0:00");
    // 384: ข้อความอยู่ใต้คลื่นเสียง ไม่ทับปุ่ม 1x
    const wave = (await off.locator(".voice-wave").boundingBox())!;
    const err = (await off.locator(".voice-err").boundingBox())!;
    const speed = (await off.locator(".voice-speed").boundingBox())!;
    expect(err.y).toBeGreaterThanOrEqual(wave.y + wave.height - 1);
    expect(err.y).toBeGreaterThanOrEqual(speed.y + speed.height - 1);
    expect(await reader.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await reader.page.screenshot({ path: `${SHOTS}/error-offline-384.png` });
    await reader.ctx.setOffline(false);
    await off.getByRole("button", { name: "ลองใหม่" }).click();
    await playsForReal(off);
    await s.ctx.close();
    await reader.ctx.close();
  });

  // #voice-msg-fail (Kelvin 13:05 · Android Chrome): ไฟล์ MP4 ของ Chrome มี "vp09" ใน ftyp → เซิร์ฟเวอร์เคยปัดเป็น "ไฟล์ชนิดนี้ส่งไม่ได้"
  for (const mime of ["audio/mp4", "audio/webm;codecs=opus"]) {
    test(`อัดเป็น ${mime} (เหมือน Chrome Android / Chrome คอม) → ส่งสำเร็จ ไม่ขึ้น "ไฟล์ชนิดนี้ส่งไม่ได้"`, async () => {
      const s = await open(fakeMic!, "nok", roomPath(data().dm), { onlyMime: mime });
      await inRoom(s.page);
      const before = await bubbles(s.page);
      const res = s.page.waitForResponse((r) => r.url().includes("/api/files?") && r.url().includes("voice=1") && r.request().method() === "POST");
      await hold(s.page, 3000); // #voice-smoke: อัด 3 วิ
      const r = await res;
      expect(r.status(), await r.text()).toBe(201);
      expect((await r.json()).key).toMatch(mime.startsWith("audio/mp4") ? /\.m4a$/ : /\.webm$/);
      await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
      await expect(s.page.getByText("ไฟล์ชนิดนี้ส่งไม่ได้", { exact: false })).toHaveCount(0);
      await expect(s.page.locator(".voice-retry, .voice-fail")).toHaveCount(0);
      const mine = s.page.locator(".msg.mine .voice-bubble").last();
      await mine.getByRole("button", { name: "เล่น" }).click();
      await playsForReal(mine);
      await s.ctx.close();
    });
  }

  test("เลื่อนซ้าย = ยกเลิก · แตะสั้น = อัดแบบไม่ต้องกดค้าง (#voice-cancel แทน 'สั้นเกินไป')", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    const up = uploads(s.page);
    const before = await bubbles(s.page);
    await hold(s.page, 1500, { dx: -140, dy: 0 });
    await expect(s.page.locator(".voice-toast")).toHaveText("ยกเลิกแล้ว");
    expect(await micOff(s.page)).toBe(true);
    await hold(s.page, 300);
    await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible();
    await expect(s.page.locator(".composer p.help")).not.toContainText("สั้นเกินไป");
    await s.page.locator(".voice-panel .voice-cancel").click();
    await expect(s.page.locator(".voice-panel")).toHaveCount(0);
    await s.page.waitForTimeout(1500);
    expect(await bubbles(s.page)).toBe(before);
    expect(up.v).toBe(0);
    expect(await micOff(s.page)).toBe(true);
    await s.ctx.close();
  });

  test("#voice-cancel: กดค้าง + แตะ ยกเลิก ด้วยอีกนิ้ว · ลากนิ้วไปปล่อยบนปุ่ม = ทิ้งเสียง ไม่อัปโหลด ไมค์ปิด", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    const up = uploads(s.page);
    const before = await bubbles(s.page);
    const c = await micCenter(s.page);
    // อีกนิ้วแตะปุ่มยกเลิกขณะนิ้วแรกยังกดไมค์
    await s.page.mouse.move(c.x, c.y);
    await s.page.mouse.down();
    const btn = s.page.locator(".voice-hold .voice-cancel");
    await expect(btn).toBeVisible();
    await expect(btn).toContainText("ยกเลิก");
    await expect(btn).toHaveAttribute("aria-label", "ยกเลิกการอัดเสียง");
    const bb = (await btn.boundingBox())!;
    expect(bb.height).toBeGreaterThanOrEqual(48);
    expect(bb.width).toBeGreaterThanOrEqual(48);
    await s.page.waitForTimeout(1200);
    await btn.dispatchEvent("click");
    await expect(s.page.locator(".voice-hold")).toHaveCount(0);
    await s.page.mouse.up(); // นิ้วแรกปล่อยทีหลัง = ไม่ส่ง
    await expect(s.page.locator(".voice-toast")).toHaveText("ยกเลิกแล้ว");
    expect(await micOff(s.page)).toBe(true);
    // ลากจากไมค์ไปปล่อยบนปุ่มยกเลิก
    await s.page.mouse.move(c.x, c.y);
    await s.page.mouse.down();
    await expect(btn).toBeVisible();
    await s.page.waitForTimeout(1200);
    const b2 = (await btn.boundingBox())!;
    await s.page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 12 });
    await s.page.mouse.up();
    await expect(s.page.locator(".voice-hold")).toHaveCount(0);
    await s.page.waitForTimeout(1500);
    expect(await bubbles(s.page)).toBe(before);
    expect(up.v).toBe(0);
    expect(await micOff(s.page)).toBe(true);
    await expect(s.page.locator(".voice-toast")).toHaveCount(0); // หายเองใน 1–2 วิ
    await s.ctx.close();
  });

  test("#voice-cancel: แตะสั้น → ล็อก → ส่ง (มือเดียว) · ปล่อยก่อนไมค์พร้อม = ไม่ค้างอัด", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm), { gumDelay: 800 });
    await inRoom(s.page);
    const before = await bubbles(s.page);
    // แตะ 100 ms ขณะไมค์ยังไม่พร้อม (หน่วง 800 ms) → เมื่อพร้อม = โหมดล็อก มีปุ่มยกเลิก/ส่ง (เดิมค้างโหมดกดค้างโดยไม่มีนิ้ว)
    await hold(s.page, 100);
    await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible({ timeout: 5000 });
    await expect(s.page.locator(".voice-hold")).toHaveCount(0);
    await s.page.locator(".voice-panel .voice-cancel").click();
    expect(await micOff(s.page)).toBe(true);
    // แตะสั้นอีกครั้ง → พูด → ส่ง
    await hold(s.page, 100);
    await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible({ timeout: 5000 });
    await s.page.waitForTimeout(1300);
    await s.page.getByRole("button", { name: "ส่งข้อความเสียง" }).click();
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    expect(await micOff(s.page)).toBe(true);
    // ยกเลิกระหว่างรอไมค์ (ระบบยกเลิกนิ้ว) = ไมค์ที่เพิ่งเปิดถูกปิดทันที ไม่มีแผงอัดค้าง
    const opened = await micOpened(s.page);
    await s.page.locator(".mic-btn").dispatchEvent("pointerdown", { button: 0, pointerId: 1 });
    await s.page.locator(".mic-btn").dispatchEvent("pointercancel", { pointerId: 1 });
    await expect.poll(() => micOpened(s.page), { timeout: 5000 }).toBe(opened + 1);
    expect(await micOff(s.page)).toBe(true);
    await expect(s.page.locator(".voice-hold, .voice-panel")).toHaveCount(0);
    await s.ctx.close();
  });

  test("#voice-cancel: ภาพ 320/360/412 × ตัวหนังสือ 100/150% × ไทย/อังกฤษ — กดค้าง · ล็อก · ฟองเสียง ไม่ล้น ไม่ทับ ปุ่มยกเลิก/เวลา/ส่ง อยู่ครบ", async () => {
    test.setTimeout(240_000);
    for (const locale of ["th", "en"])
      for (const width of [320, 360, 412])
        for (const zoom of [1, 1.5]) {
          const tag = `${locale}-${width}-${zoom * 100}`;
          const s = await open(fakeMic!, "nok", roomPath(data().dm), { locale, width, zoom });
          await inRoom(s.page);
          const inside = async (sel: string) => {
            const b = (await s.page.locator(sel).first().boundingBox())!;
            expect(b, `${tag} ${sel}`).not.toBeNull();
            expect(b.x, `${tag} ${sel}`).toBeGreaterThanOrEqual(0);
            expect(b.x + b.width, `${tag} ${sel}`).toBeLessThanOrEqual(width + 0.5);
            expect(b.width, `${tag} ${sel}`).toBeGreaterThan(8);
          };
          const c = await micCenter(s.page);
          await s.page.mouse.move(c.x, c.y);
          await s.page.mouse.down();
          await expect(s.page.locator(".voice-hold")).toBeVisible();
          await s.page.waitForTimeout(600);
          for (const sel of [".voice-hold .voice-cancel", ".voice-hold .voice-time"]) await inside(sel);
          await s.page.screenshot({ path: `${SHOTS}/cancel-hold-${tag}.png` });
          await s.page.mouse.move(c.x, c.y - 120, { steps: 8 }); // ล็อก
          await s.page.mouse.up();
          await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible();
          for (const sel of [".voice-panel .voice-cancel", ".voice-panel .voice-time", ".voice-panel .ibtn-accent"]) await inside(sel);
          expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), tag).toBe(true);
          await s.page.screenshot({ path: `${SHOTS}/cancel-locked-${tag}.png` });
          await s.page.locator(".voice-panel .voice-cancel").click();
          // ฟองข้อความเสียง: คลื่นไม่ล้นช่อง · เวลา/1x ไม่ทับคลื่น
          const p = s.page.locator(".msg .voice-player").last();
          await p.scrollIntoViewIfNeeded();
          const r = await p.evaluate((el) => {
            const box = (q: string) => el.querySelector(q)!.getBoundingClientRect();
            const w = box(".voice-wave"), t = box(".voice-time"), sp = box(".voice-speed");
            const bars = [...el.querySelectorAll(".voice-wave i")].map((i) => i.getBoundingClientRect());
            const visible = bars.filter((b) => b.right > w.left && b.left < w.right);
            const overlap = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
            return { overT: overlap(w, t), overS: overlap(w, sp), tS: overlap(t, sp), out: visible.some((b) => b.right > w.right + 0.5), sw: el.scrollWidth <= el.clientWidth + 1 };
          });
          expect(r, tag).toEqual({ overT: false, overS: false, tS: false, out: false, sw: true });
          await s.page.screenshot({ path: `${SHOTS}/cancel-bubble-${tag}.png` });
          await s.ctx.close();
        }
  });

  test("เลื่อนขึ้น = ล็อก → หยุด → ฟังก่อนส่ง → ส่ง", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm));
    await inRoom(s.page);
    const before = await bubbles(s.page);
    await hold(s.page, 500, { dx: 0, dy: -120 });
    await expect(s.page.locator(".voice-panel[data-mode=locked]")).toBeVisible();
    await s.page.waitForTimeout(1300);
    await s.page.screenshot({ path: `${SHOTS}/locked-384.png` });
    await s.page.getByRole("button", { name: "หยุดอัด (ฟังก่อนส่ง)" }).click();
    await expect(s.page.locator(".voice-panel[data-mode=review] .voice-player")).toBeVisible();
    await s.page.getByRole("button", { name: "ส่งข้อความเสียง" }).click();
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await s.ctx.close();
  });

  test("ครบเวลาสูงสุด = ส่งเอง (ย่น 5 นาทีเหลือ 1.5 วิในเทสต์)", async () => {
    const s = await open(fakeMic!, "nok", roomPath(data().dm), { maxMs: 1500 });
    await inRoom(s.page);
    const before = await bubbles(s.page);
    const mic = s.page.locator(".mic-btn");
    const box = (await mic.boundingBox())!;
    await s.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await s.page.mouse.down();
    await expect.poll(() => bubbles(s.page), { timeout: 8000 }).toBe(before + 1);
    await s.page.mouse.up();
    await s.ctx.close();
  });

  for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
    test(`ครั้งแรก: อธิบายก่อนขอสิทธิ์ไมค์ 384px ${locale}`, async () => {
      const s = await open(fakeMic!, "nok", roomPath(data().dm), { locale, explained: false });
      await inRoom(s.page);
      await s.page.locator(".mic-btn").dispatchEvent("pointerdown", { button: 0, pointerId: 1 });
      await expect(s.page.locator(".voice-explain")).toBeVisible();
      expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (locale === "th") await s.page.screenshot({ path: `${SHOTS}/explain-384.png` });
      await s.ctx.close();
    });
  }
});

test("เล่นคลิปได้ทุกชนิดที่เบราว์เซอร์รองรับ (WebM/Ogg Opus · MP4 AAC)", async ({ browser, browserName }) => {
  const s = await open(browser, "ton", roomPath(data().callDm)); // mint = บัญชีใหม่ < 24 ชม. ส่งไฟล์ไม่ได้ (ถูกต้อง)
  await inRoom(s.page);
  const support = await s.page.evaluate(() => {
    const a = document.createElement("audio");
    return { webm: a.canPlayType('audio/webm; codecs="opus"'), ogg: a.canPlayType('audio/ogg; codecs="opus"'), m4a: a.canPlayType('audio/mp4; codecs="mp4a.40.2"') };
  });
  console.log(`[codec] ${browserName}: ${JSON.stringify(support)}`);
  const room = data().callDm;
  for (const ext of ["webm", "ogg", "m4a"] as const) {
    const bytes = [...readFileSync(`e2e/fixtures/voice.${ext}`)];
    const key = await s.page.evaluate(
      async ({ room, bytes }) => {
        const csrf = document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
        const r = await fetch(`/chat/api/files?room=${encodeURIComponent(room)}&voice=1&dur=3000&wave=AQIDBAU`, { method: "POST", headers: { "x-csrf-token": csrf, "Content-Type": "application/octet-stream" }, body: new Uint8Array(bytes) });
        return ((await r.json()) as { key: string }).key;
      },
      { room, bytes },
    );
    expect(key).toContain(`.${ext}`);
    if (!support[ext]) continue; // เครื่องนี้เล่นชนิดนี้ไม่ได้ (เช่น Chromium โอเพนซอร์สไม่มี AAC) — Chrome จริง/Safari เล่นได้
    const played = await s.page.evaluate(async (k) => {
      // ถอดรหัสจริงทั้งคลิป (ไม่พึ่งลำโพงของเครื่องทดสอบ) → ได้ความยาว ~3 วิ = เล่นได้
      const buf = await (await fetch(`/chat/api/files/${k}`)).arrayBuffer();
      try {
        const ctx = new OfflineAudioContext(1, 48_000, 48_000);
        const audio = await ctx.decodeAudioData(buf);
        return audio.duration > 2.5;
      } catch {
        return false;
      }
    }, key);
    expect(played, `${browserName} เล่น ${ext}`).toBe(true);
    // #esport-voice-play-bug: เล่นผ่าน <audio> จาก blob: ภายใต้ CSP จริงของหน้า (เดิม CSP บล็อก → NotSupportedError ทุกเครื่อง)
    const element = await s.page.evaluate(async (k) => {
      const url = URL.createObjectURL(await (await fetch(`/chat/api/files/${k}`)).blob());
      const a = new Audio(url);
      a.muted = true;
      try {
        await a.play();
        await new Promise((r) => setTimeout(r, 400));
        return a.error ? `error ${a.error.code}` : "ok";
      } catch (e) {
        return `${(e as Error).name} ${a.error?.code ?? ""}`;
      } finally {
        a.pause();
      }
    }, key);
    expect(element, `${browserName} <audio> ${ext}`).toBe("ok");
  }
  await s.ctx.close();
});

// #voice-msg-fail: WebKit (Safari) อัดด้วย MediaRecorder จริง (เสียงสังเคราะห์ ไม่ต้องใช้ไมค์) → เซิร์ฟเวอร์รับไฟล์ที่ Safari สร้าง
test("WebKit: ไฟล์ที่ MediaRecorder ของ Safari อัด → อัปโหลดเป็นข้อความเสียงได้ (201)", async ({ browser, browserName }) => {
  test.skip(browserName !== "webkit", "ทดสอบไฟล์ของ WebKit");
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", storageState: `${STATE}/nok.json` });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${roomPath(data().dm)}`);
  await inRoom(page);
  const out = await page.evaluate(async (room) => {
    if (typeof MediaRecorder === "undefined") return { skip: "no MediaRecorder" };
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const dst = ac.createMediaStreamDestination();
    osc.connect(dst);
    osc.start();
    const mime = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return { skip: "no audio mime" };
    const mr = new MediaRecorder(dst.stream, { mimeType: mime });
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => chunks.push(e.data);
    mr.start(250);
    await new Promise((r) => setTimeout(r, 3000)); // #voice-smoke: อัด 3 วิ
    await new Promise((r) => { mr.onstop = r; mr.stop(); });
    osc.stop();
    const blob = new Blob(chunks);
    if (!blob.size) return { skip: "empty recording" };
    const csrf = document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
    const r = await fetch(`/chat/api/files?room=${encodeURIComponent(room)}&voice=1&dur=3000&wave=AQID`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "x-csrf-token": decodeURIComponent(csrf) }, body: blob });
    return { mime, size: blob.size, status: r.status, body: await r.text() };
  }, data().dm);
  test.info().annotations.push({ type: "webkit-recorder", description: JSON.stringify({ ...out, body: undefined }) });
  test.skip("skip" in out, String((out as { skip?: string }).skip));
  const o = out as { status: number; body: string };
  expect(o.status, o.body).toBe(201);
  await ctx.close();
});

// #voice-smoke: ตัวตรวจเดียวกับที่ smoke หลัง deploy production ใช้ (scripts/smoke-voice.sh) — ไฟล์อัดจริง 3 วิ
test("smoke เสียง: Chrome webm/mp4 · AAC m4a · Ogg Opus ผ่าน · คลิปวิดีโอถูกปัด (415)", async ({ request, browserName }) => {
  test.skip(browserName !== "chromium", "ไม่ขึ้นกับเบราว์เซอร์ — รันครั้งเดียว");
  for (const [f, want] of [["chrome-opus.webm", "webm"], ["chrome.m4a", "m4a"], ["aac.m4a", "m4a"], ["opus.ogg", "ogg"], ["video-not-voice.mp4", null]] as const) {
    const r = await request.post(`${BASE}/chat/api/health/voice`, { headers: { Origin: BASE, "Content-Type": "application/octet-stream" }, data: readFileSync(`e2e/fixtures/voice/${f}`) });
    expect(r.status(), f).toBe(want ? 200 : 415);
    if (want) expect((await r.json()).ext, f).toBe(want);
  }
});
