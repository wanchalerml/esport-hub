/**
 * #msg-forward (issue #206 PR A): มือถือจำลอง (touch) กดค้างข้อความ → แผ่นล่าง → ส่งต่อ → ปลายทางเปิดรูป/เล่นเสียงได้
 * - กดค้างรูป/เสียง/ตัวหนังสือ เปิดแผ่น และปล่อยนิ้วแล้วไม่เปิดรูป/ไม่เล่นเสียง · ลากเลื่อนจอไม่เปิดแผ่น · ปุ่มย้อนกลับปิดแผ่น
 * - ภาพ 360px ไทย/อังกฤษ ตัวหนังสือ 100% / 150% → docs/review/msg-forward/ (ไม่ track)
 * Chromium (CDP touch) · fw1 ส่งต่อจากห้องกับ fw2 ไปห้องกับ fw3 (serial)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/msg-forward";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { fwSrc: string; fwDst: string };
const path = (room: string) => `/c/${encodeURIComponent(room)}`;

/** WebView textZoom (ชุดเดียวกับ e2e/chat-room-fit) */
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

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "touch ผ่าน CDP — Chromium");
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "fw1" | "fw2" | "fw3", room: string, lang = "th", zoom = 1) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: 360, height: 760 },
    hasTouch: true,
    isMobile: true,
    storageState: `${STATE}/${who}.json`,
  });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  await ctx.addInitScript(textZoom, zoom);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}${path(room)}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page, errors };
}

/**
 * นิ้วจริง (CDP touch): กดค้าง ms นับจากตอนที่หน้าเว็บได้รับการแตะจริง (เครื่อง CI หน่วง = แตะกับยกมาพร้อมกันได้) · move = ลากแนวตั้ง (เลื่อนจอ)
 * คืนลำดับเหตุการณ์ที่หน้าเว็บเห็น ไว้แนบกับ expect (แดงแล้วรู้ว่านิ้วลงที่ไหน/ถูกยกเลิกไหม)
 */
async function touchHold(page: Page, loc: Locator, ms: number, move = 0): Promise<string> {
  // รูปที่ยังโหลดอยู่ดันฟองหนีหลังวัดตำแหน่ง (นิ้วไปลงช่องพิมพ์) → รอรูปครบ + ฟองนิ่งก่อน · จอไม่ตามล่างสุดเองมีเทสต์แยก (#chat-bottom-stick)
  await loc.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".msg img")].every((i) => i.complete), null, { timeout: 20_000 });
  let b = { x: 0, y: -1, width: 0, height: 0 };
  await expect
    .poll(async () => {
      const was = b.y;
      await loc.scrollIntoViewIfNeeded();
      b = (await loc.boundingBox())!;
      return b.y === was;
    }, { intervals: [100] })
    .toBe(true);
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.evaluate((t) => {
    const log: string[] = [];
    const t0 = performance.now();
    const note = (e: Event) => {
      const el = e.target as Partial<Element>;
      log.push(`${Math.round(performance.now() - t0)}ms ${e.type} ${el.closest?.(".msg") ? "ฟอง" : (el.className ?? "document")}`);
    };
    for (const n of ["pointerdown", "pointerup", "pointercancel", "contextmenu"]) addEventListener(n, note, true);
    (window as unknown as { __hold: Promise<string> }).__hold = new Promise((ok) => {
      addEventListener("pointerdown", () => setTimeout(() => ok(log.join(" → ")), t), { capture: true, once: true });
      setTimeout(() => ok(`หน้าเว็บไม่ได้รับการแตะ: ${log.join(" → ")}`), 10_000);
    });
  }, ms);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 6 && move; i++) {
    await page.waitForTimeout(20);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - (move * i) / 6 }] });
  }
  const seen = await page.evaluate(() => (window as unknown as { __hold: Promise<string> }).__hold);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  return seen;
}

/** fw2 ส่งรูป + ข้อความเสียง (อัดจากเสียงสังเคราะห์ในเบราว์เซอร์) + ตัวหนังสือ เข้าห้องต้นทาง */
async function seed(page: Page, room: string, tag: string) {
  await page.evaluate(
    async ({ room, tag }) => {
      const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
      const post = (url: string, body: BodyInit, type: string) => fetch(url, { method: "POST", headers: { "Content-Type": type, "x-csrf-token": csrf }, body }).then((r) => r.json() as Promise<{ key: string }>);
      const send = (b: unknown) => post(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, JSON.stringify(b), "application/json");
      // รูป
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = "#1E4DD4";
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = "#6ED78B";
      g.fillRect(40, 40, 160, 80);
      const png = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
      const img = await post(`/chat/api/upload?room=${encodeURIComponent(room)}`, png, "image/png");
      await send({ attachments: [img.key], nonce: crypto.randomUUID() });
      // เสียง 1.6 วิ (oscillator → MediaRecorder opus/webm)
      const ac = new AudioContext();
      const osc = ac.createOscillator();
      const dst = ac.createMediaStreamDestination();
      osc.connect(dst);
      osc.start();
      const rec = new MediaRecorder(dst.stream, { mimeType: "audio/webm;codecs=opus" });
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start();
      await new Promise((r) => setTimeout(r, 1600));
      rec.stop();
      await stopped;
      osc.stop();
      const voice = new Blob(parts, { type: "audio/webm" });
      const v = await post(`/chat/api/files?room=${encodeURIComponent(room)}&voice=1&dur=1600&wave=AQIDBAUGBwgJ`, voice, "application/octet-stream");
      await send({ attachments: [v.key], nonce: crypto.randomUUID() });
      await send({ content: `ข้อความทดสอบส่งต่อ ${tag}`, nonce: crypto.randomUUID() });
    },
    { room, tag },
  );
}

test("กดค้าง รูป/เสียง/ตัวหนังสือ → ส่งต่อ → ปลายทางเปิดรูปและเล่นเสียงได้ · ป้ายส่งต่อไม่มีชื่อคนเดิม · เลื่อนจอไม่เปิดแผ่น · ย้อนกลับปิดแผ่น", async () => {
  test.setTimeout(180_000);
  const { fwSrc, fwDst } = data();
  const tag = `t${Date.now().toString(36)}`;
  const src = await open("fw2", fwSrc);
  await seed(src.page, fwSrc, tag);
  await src.ctx.close();

  const me = await open("fw1", fwSrc);
  const p = me.page;
  const text = p.locator(".msg", { hasText: `ข้อความทดสอบส่งต่อ ${tag}` }).last();
  const photo = p.locator(".msg img.att").last();
  const voice = p.locator(".msg .voice-bubble").last();
  await expect(text).toBeVisible({ timeout: 10_000 });
  await expect(photo).toBeVisible();
  await expect(voice).toBeVisible();

  // ลากเลื่อนจอบนข้อความ = ไม่เปิดแผ่น
  await touchHold(p, text, 600, 60);
  await expect(p.getByTestId("msg-sheet")).toHaveCount(0);

  // กดค้างรูป → แผ่น · ปล่อยนิ้วแล้วไม่เปิดรูป
  await expect(p.getByTestId("msg-sheet"), await touchHold(p, photo, 700)).toBeVisible();
  await expect(p.getByTestId("photo-viewer")).toHaveCount(0);
  for (const b of await p.getByTestId("msg-sheet").locator("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await p.screenshot({ path: `${SHOTS}/sheet-th-100.png` });
  // ปุ่มย้อนกลับ (เบราว์เซอร์/แอป) ปิดแผ่น อยู่ห้องเดิม
  await p.goBack();
  await expect(p.getByTestId("msg-sheet")).toHaveCount(0);
  expect(p.url()).toContain(path(fwSrc));

  // กดค้างเสียง → แผ่น · ไม่เล่นเสียง
  await expect(p.getByTestId("msg-sheet"), await touchHold(p, voice.locator(".voice-wave"), 700)).toBeVisible();
  await expect(voice.locator(".voice-wave i.on")).toHaveCount(0);
  await p.getByTestId("msg-sheet").getByRole("button", { name: "ปิด" }).click();

  // ส่งต่อ ตัวหนังสือ / รูป / เสียง ไปห้องกับ fw3
  for (const target of [text, photo, voice.locator(".voice-wave")]) {
    await touchHold(p, target, 700);
    await p.getByTestId("msg-sheet").getByRole("button", { name: "ส่งต่อ" }).click();
    const sheet = p.getByTestId("forward-sheet");
    await expect(sheet).toBeVisible();
    await sheet.locator(`.share-row[data-room="${fwDst}"]`).click();
    await sheet.getByTestId("forward-send").click();
    await expect(p.getByTestId("fwd-done")).toContainText("ส่งต่อแล้ว");
    await expect(sheet).toHaveCount(0);
  }
  expect(p.url()).toContain(path(fwSrc)); // ส่งแล้วอยู่ห้องเดิม
  await expect(p.getByTestId("fwd-done").getByRole("button", { name: "เปิดห้อง" })).toBeVisible();
  expect(me.errors).toEqual([]);
  await me.ctx.close();

  // ปลายทาง: 3 ฟองมีป้าย "ส่งต่อ" ไม่มีชื่อคนส่งเดิม · เปิดรูปได้ · เล่นเสียงได้
  const dst = await open("fw3", fwDst);
  const d = dst.page;
  const fwdMsgs = d.locator(".msg", { has: d.getByTestId("fwd-tag") });
  // นับจากข้อความของรอบนี้ (tag) — ลองซ้ำ/รันซ้ำแล้วของรอบก่อนยังอยู่ในห้อง
  await expect.poll(() => fwdMsgs.evaluateAll((els, t) => els.length - els.findIndex((e) => e.textContent?.includes(t)), tag), { timeout: 10_000 }).toBe(3);
  await expect(fwdMsgs.nth((await fwdMsgs.count()) - 3)).not.toContainText("FW Source");
  await expect(d.locator(".msg", { hasText: `ข้อความทดสอบส่งต่อ ${tag}` }).getByTestId("fwd-tag")).toBeVisible();
  const dImg = fwdMsgs.locator("img.att").last();
  await expect.poll(() => dImg.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(240);
  await dImg.click();
  await expect(d.getByTestId("photo-viewer")).toBeVisible();
  await d.goBack();
  await expect(d.getByTestId("photo-viewer")).toHaveCount(0);
  const dVoice = fwdMsgs.locator(".voice-bubble").last();
  await dVoice.getByRole("button", { name: "เล่น" }).click();
  await expect(dVoice.locator(".voice-wave i.on").first()).toBeVisible({ timeout: 6000 });
  await expect(dVoice.locator(".voice-player[data-error]")).toHaveCount(0);
  await dst.ctx.close();
});

test("#msg-forward-fix1: กดค้างนาน 1.5 วิ แผ่นไม่ปิดเอง · เครื่องไม่ส่ง click ตอนยกนิ้ว แตะ 'ส่งต่อ' ครั้งแรกยังทำงาน · ไฟล์หมดอายุ = ปิดแผ่น + บอกเหตุ", async () => {
  test.setTimeout(120_000);
  const { fwSrc } = data();
  const src = await open("fw2", fwSrc); // ข้อมูลของตัวเอง (รันเดี่ยวได้)
  await seed(src.page, fwSrc, `f${Date.now().toString(36)}`);
  await src.ctx.close();
  const me = await open("fw1", fwSrc);
  const p = me.page;
  const text = p.locator(".msg .bubble", { hasText: "ข้อความทดสอบส่งต่อ" }).last();
  await expect(text).toBeVisible({ timeout: 10_000 });

  // กดค้างนาน (เกินเวลากลืนเดิม 800 ms) แล้วยกนิ้ว → แผ่นต้องยังอยู่
  await touchHold(p, text, 1500);
  const sheet = p.getByTestId("msg-sheet");
  await expect(sheet).toBeVisible();
  await p.waitForTimeout(600);
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "ปิด" }).click();
  await expect(sheet).toHaveCount(0);

  // เครื่องที่ไม่ส่ง click หลังกดค้าง: ตัด click ตอนยกนิ้วทิ้งที่ window (ไม่ถึง document) → แตะ "ส่งต่อ" ทันทีต้องเปิดแผ่นเลือกห้อง
  await p.evaluate(() => {
    const kill = (e: Event) => e.stopImmediatePropagation();
    window.addEventListener("click", kill, true);
    (window as unknown as { __unkill: () => void }).__unkill = () => window.removeEventListener("click", kill, true);
  });
  await touchHold(p, text, 700);
  await expect(sheet).toBeVisible();
  await p.evaluate(() => (window as unknown as { __unkill: () => void }).__unkill());
  await sheet.getByRole("button", { name: "ส่งต่อ" }).tap();
  await expect(p.getByTestId("forward-sheet")).toBeVisible();
  await p.getByTestId("forward-sheet").getByRole("button", { name: "ยกเลิก" }).click();
  await me.ctx.close();

  // ไฟล์หมดอายุ (เซิร์ฟเวอร์ส่ง gone มา) → กดส่งต่อ = แผ่นปิด + ข้อความเตือนอยู่บนจอ ไม่ซ่อนหลังแผ่น
  const ex = await open("fw1", fwSrc);
  await ex.page.close();
  const q = await ex.ctx.newPage();
  await q.routeWebSocket(/\/api\/rt\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((msg) => {
      try {
        const m = JSON.parse(String(msg)) as { t: string; history?: { files?: { gone?: boolean }[] }[] };
        if (m.t === "hello" && m.history) {
          for (const h of m.history) for (const f of h.files ?? []) f.gone = true;
          return ws.send(JSON.stringify(m));
        }
      } catch {}
      ws.send(msg);
    });
  });
  await q.goto(`${BASE}${path(fwSrc)}`);
  await q.waitForSelector(".composer textarea");
  const gone = q.locator(".msg", { has: q.locator(".voice-bubble, .file-card, .voice-player") }).last();
  await expect(gone).toBeVisible({ timeout: 10_000 });
  await touchHold(q, gone, 700);
  await expect(q.getByTestId("msg-sheet")).toBeVisible();
  await q.getByTestId("msg-sheet").getByRole("button", { name: "ส่งต่อ" }).click();
  await expect(q.getByTestId("msg-sheet")).toHaveCount(0);
  await expect(q.getByTestId("forward-sheet")).toHaveCount(0);
  await expect(q.locator(".composer-top .help")).toHaveText("ไฟล์หมดอายุแล้ว ส่งต่อไม่ได้");
  await ex.ctx.close();
});

test("ภาพ 360px ไทย/อังกฤษ ตัวหนังสือ 100% / 150%: แผ่นข้อความ · แผ่นเลือกห้อง · ฟองที่ส่งต่อ ไม่ล้นจอ", async () => {
  test.setTimeout(180_000);
  const { fwSrc, fwDst } = data();
  for (const lang of ["th", "en"])
    for (const zoom of [1, 1.5]) {
      const tag = `${lang}-${zoom * 100}`;
      const me = await open("fw1", fwSrc, lang, zoom);
      const p = me.page;
      const last = p.locator(".msg .bubble").last();
      const seen = await touchHold(p, last, 700);
      const sheet = p.getByTestId("msg-sheet");
      await expect(sheet, `${tag}: ${seen}`).toBeVisible();
      const fits = async () => expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await fits();
      for (const b of await sheet.locator("button").all()) {
        const bb = (await b.boundingBox())!;
        expect(bb.height, tag).toBeGreaterThanOrEqual(44);
        expect(bb.x + bb.width, tag).toBeLessThanOrEqual(361);
      }
      await p.screenshot({ path: `${SHOTS}/sheet-${tag}.png` });
      await sheet.getByRole("button", { name: lang === "th" ? "ส่งต่อ" : "Forward" }).click(); // แถวแรก = อีโมจิ/ตอบกลับ (#msg-react)
      const fs = p.getByTestId("forward-sheet");
      await expect(fs.locator(".share-row").first()).toBeVisible();
      await fits();
      await p.screenshot({ path: `${SHOTS}/pick-${tag}.png` });
      await fs.getByRole("button", { name: lang === "th" ? "ยกเลิก" : "Cancel" }).click();
      await me.ctx.close();
      const dst = await open("fw3", fwDst, lang, zoom);
      await dst.page.locator(".msg .fwd-tag").last().scrollIntoViewIfNeeded();
      await expect(dst.page.locator(".msg .fwd-tag").last()).toBeVisible();
      expect(await dst.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await dst.page.screenshot({ path: `${SHOTS}/bubble-${tag}.png` });
      await dst.ctx.close();
    }
});
