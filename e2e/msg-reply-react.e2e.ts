/**
 * #msg-reply + #msg-react (issue #207 PR 1): มือถือจำลอง (touch) 2 เครื่อง rr1 ↔ rr2
 * - กดค้าง → แถวอีโมจิ/ตอบกลับ · ปัดขวา = ตอบกลับ (แนวตั้ง/ขอบซ้าย/ปัดสั้น ไม่ใช่) · อีกเครื่องเห็นสด · ใครกด/เอาออก
 * - แตะตัวอย่าง → เลื่อนไป + ไฮไลต์ แม้ต้นฉบับยังไม่โหลด · ลบต้นฉบับ = เนื้อหาในตัวอย่างหายทันที · หลุดเน็ตกลางส่ง = ยังตอบกลับข้อความเดิม
 * - 320/360 px × 100/150% × 6 ภาษา ไม่ล้น ปุ่ม ≥ 44px → docs/review/msg-reply-react/ (ไม่ track)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/msg-reply-react";
test.describe.configure({ mode: "serial" });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { rrDm: string }).rrDm;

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
  browser = await chromium.launch();
});
test.afterAll(async () => browser?.close());

async function open(who: "rr1" | "rr2", o: { lang?: string; zoom?: number; width?: number; dpr?: number; before?: (p: Page) => Promise<void> } = {}) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: o.width ?? 360, height: 760 },
    deviceScaleFactor: o.dpr ?? 1,
    hasTouch: true,
    isMobile: true,
    storageState: `${STATE}/${who}.json`,
  });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  await ctx.addInitScript(textZoom, o.zoom ?? 1);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await o.before?.(page);
  await page.goto(`${BASE}/c/${encodeURIComponent(room())}`);
  await page.waitForSelector(".composer textarea");
  await expect(page.locator(".msgs")).toBeVisible();
  return { ctx, page, errors };
}

/** นิ้วจริง (CDP touch): กดค้าง ms หรือลาก dx/dy */
async function finger(page: Page, loc: Locator, o: { ms?: number; dx?: number; dy?: number; x0?: number }) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  const x = o.x0 ?? b.x + Math.min(b.width / 2, 60);
  const y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8 && (o.dx || o.dy); i++) {
    await page.waitForTimeout(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + ((o.dx ?? 0) * i) / 8, y: y + ((o.dy ?? 0) * i) / 8 }] });
  }
  await page.evaluate((t) => new Promise((ok) => setTimeout(ok, t)), o.ms ?? 30); // จับเวลาในหน้าเว็บ (เครื่องหน่วง = แตะกับยกมาพร้อมกัน)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}
async function post(page: Page, body: Record<string, unknown>): Promise<string> {
  return page.evaluate(
    async ({ r, body }) => {
      const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
      const res = await fetch(`/chat/api/rooms/${encodeURIComponent(r)}/messages`, { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ nonce: crypto.randomUUID(), ...body }) });
      const j = (await res.json()) as { id?: string; message?: { id: string } };
      if (!res.ok) throw new Error(JSON.stringify(j));
      return (j.id ?? j.message?.id)!;
    },
    { r: room(), body },
  );
}
const bubble = (p: Page, text: string) => p.locator(".msg", { hasText: text }).last();
const say = async (p: Page, text: string) => {
  await p.locator(".composer textarea").fill(text);
  await p.locator(".composer button[type=submit]").click();
};

test("อีโมจิ: กดค้าง → เลือก → อีกเครื่องเห็นสด → ใครกด → เอาออก · คีย์บอร์ดใช้ได้ · ย้อนกลับ/Esc ปิดแผ่น", async () => {
  const [a, b] = [await open("rr1"), await open("rr2")];
  const t = `อีโมจิ ${Date.now().toString(36)}`;
  await post(b.page, { content: t });
  const [ma, mb] = [bubble(a.page, t), bubble(b.page, t)];
  await expect(ma).toBeVisible();
  await finger(a.page, ma.locator(".bubble"), { ms: 700 });
  await expect(a.page.getByTestId("msg-sheet")).toBeVisible();
  await a.page.getByTestId("react-bar").getByRole("button", { name: "❤️" }).tap();
  await expect(a.page.getByTestId("msg-sheet")).toHaveCount(0);
  await expect(ma.getByTestId("react-pill")).toContainText("❤️");
  await expect(mb.getByTestId("react-pill")).toContainText("❤️");
  const pill = (await mb.getByTestId("react-pill").boundingBox())!;
  expect(Math.min(pill.width, pill.height)).toBeGreaterThanOrEqual(44);
  // อีกฝั่งกดตัวจากชุดเพิ่มเติม = 2 คน
  await finger(b.page, mb.locator(".bubble"), { ms: 700 });
  await b.page.getByTestId("react-more").tap();
  await b.page.getByTestId("react-all").getByRole("button", { name: "🔥" }).tap();
  await expect(ma.getByTestId("react-pill")).toContainText("2");
  // ใครกด → ปุ่มย้อนกลับปิด · แถวของฉัน = เอาออก
  await ma.getByTestId("react-pill").tap();
  const who = a.page.getByTestId("react-sheet");
  await expect(who).toContainText("Maximiliano Fernández");
  await a.page.goBack();
  await expect(who).toHaveCount(0);
  expect(a.page.url()).toContain(encodeURIComponent(room()));
  await ma.getByTestId("react-pill").tap();
  await who.getByRole("button", { name: /แตะเพื่อเอาออก/ }).tap();
  await expect(ma.getByTestId("react-pill")).not.toContainText("❤️");
  await expect(mb.getByTestId("react-pill")).toHaveText("🔥");
  // คีย์บอร์ด: Enter ที่ข้อความ → โฟกัสอยู่ในแผ่น → Tab ถึงอีโมจิ → Esc ปิดแล้วโฟกัสกลับ
  await ma.focus();
  await a.page.keyboard.press("Enter");
  await expect(a.page.getByTestId("msg-sheet")).toBeFocused();
  await a.page.keyboard.press("Tab");
  await expect(a.page.getByTestId("react-bar").getByRole("button").first()).toBeFocused();
  await a.page.keyboard.press("Escape");
  await expect(a.page.getByTestId("msg-sheet")).toHaveCount(0);
  await expect(ma).toBeFocused();
  // โหลดใหม่ยังอยู่
  await a.page.reload();
  await expect(bubble(a.page, t).getByTestId("react-pill")).toHaveText("🔥");
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("ตอบกลับ: แผ่น/ปัดขวา → แถบ → ส่ง → แตะไปต้นฉบับ · ปัดผิดทาง = ไม่ใช่ · ลบต้นฉบับ = เนื้อหาหายทั้งสองเครื่อง", async () => {
  const [a, b] = [await open("rr1"), await open("rr2")];
  const tag = Date.now().toString(36);
  const src = `ต้นฉบับ ${tag}`;
  await post(b.page, { content: src });
  const ma = bubble(a.page, src);
  await expect(ma).toBeVisible();
  const bar = a.page.getByTestId("reply-bar");
  // ปัดสั้น · แนวตั้ง · เริ่มจากขอบซ้าย · ปัดซ้าย = ไม่ตอบกลับ และไม่เปิดแผ่น
  for (const o of [{ dx: 35 }, { dy: -90 }, { dx: 120, x0: 12 }, { dx: -80 }]) {
    await finger(a.page, ma.locator(".bubble"), o);
    await expect(bar).toHaveCount(0);
    await expect(a.page.getByTestId("msg-sheet")).toHaveCount(0);
  }
  await finger(a.page, ma.locator(".bubble"), { dx: 90 });
  await expect(bar).toContainText(src);
  await expect(bar).toContainText("Maximiliano Fernández");
  expect(await ma.evaluate((e: HTMLElement) => e.style.transform)).toBe("");
  await a.page.waitForTimeout(500); // แตะทันทีหลังปัด (< 0.1 วิ) Chromium ไม่ส่ง click — คนจริงแตะเร็วขนาดนั้นไม่ได้
  await bar.getByRole("button", { name: "ยกเลิกการตอบกลับ" }).tap();
  await expect(bar).toHaveCount(0);
  await finger(a.page, ma.locator(".bubble"), { ms: 700 });
  await a.page.getByTestId("sheet-reply").tap();
  await expect(bar).toBeVisible();
  await expect(a.page.locator(".composer textarea")).toBeFocused();
  await say(a.page, `คำตอบ ${tag}`);
  await expect(bar).toHaveCount(0);
  const re = bubble(b.page, `คำตอบ ${tag}`);
  await expect(re.getByTestId("quote")).toContainText(src);
  // ข้อความถัดไปไม่ติดการตอบกลับ
  await say(a.page, `ธรรมดา ${tag}`);
  await expect(bubble(b.page, `ธรรมดา ${tag}`)).toBeVisible();
  await expect(bubble(b.page, `ธรรมดา ${tag}`).getByTestId("quote")).toHaveCount(0);
  await re.getByTestId("quote").tap();
  await expect(b.page.locator(".msg.flash")).toContainText(src);
  // ลบต้นฉบับ
  b.page.on("dialog", (d) => d.accept());
  const own = b.page.locator(".msg", { hasText: src }).first();
  await finger(b.page, own.locator(".bubble"), { ms: 700 });
  await b.page.getByTestId("msg-sheet").getByRole("button", { name: /ลบ/ }).tap();
  for (const p of [a.page, b.page]) {
    await expect(p.locator(".msgs")).not.toContainText(src);
    await expect(bubble(p, `คำตอบ ${tag}`).locator(".quote em")).toBeVisible();
    await expect(bubble(p, `คำตอบ ${tag}`).locator("button.quote")).toHaveCount(0);
  }
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("ตอบกลับด้วยรูป/ไฟล์แล้วอัปโหลดล้ม: แถบกลับมา ส่งซ้ำยังตอบข้อความเดิม · เริ่มตอบข้อความอื่นระหว่างรอ = ไม่ทับ", async () => {
  const a = await open("rr1");
  const p = a.page;
  const [t1, t2] = [`ล้ม 1 ${Date.now().toString(36)}`, `ล้ม 2 ${Date.now().toString(36)}`];
  await post(p, { content: t1 });
  await post(p, { content: t2 });
  await expect(bubble(p, t2)).toBeVisible();
  const reply = async (t: string) => {
    await finger(p, p.locator(".msg", { hasText: t }).first().locator(".bubble"), { ms: 700 }); // first = ต้นฉบับ (ข้อความที่อ้างถึงก็มีคำนี้)
    await p.getByTestId("sheet-reply").tap();
    await expect(p.getByTestId("reply-bar")).toContainText(t);
  };
  const png = { name: "a.png", mimeType: "image/png", buffer: await p.screenshot({ clip: { x: 0, y: 0, width: 40, height: 40 } }) };
  const pdf = { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF") };
  const full = { status: 507, json: { error: "storage_full" } };
  // รูป (หน้าดูก่อนส่ง #photo-multi): ล้ม = แผ่นอยู่ต่อ ลองใหม่ยังตอบข้อความเดิม · ปิดแผ่น = แถบยังอยู่
  const pick = p.locator('input[type=file][accept^="image/jpeg"]');
  await p.route(/\/api\/upload\?/, (r) => r.fulfill(full), { times: 1 });
  await reply(t1);
  await pick.setInputFiles(png);
  await p.getByTestId("photo-send").tap();
  await expect(p.locator(".photo-tile[data-state=failed]")).toHaveCount(1);
  await p.getByTestId("photo-cancel").tap();
  await expect(p.getByTestId("photo-sheet")).toHaveCount(0);
  await expect(p.getByTestId("reply-bar")).toContainText(t1);
  await p.route(/\/api\/upload\?/, (r) => r.fulfill(full), { times: 1 });
  await pick.setInputFiles(png);
  await p.getByTestId("photo-send").tap();
  await expect(p.locator(".photo-tile[data-state=failed]")).toHaveCount(1);
  await p.getByTestId("photo-send").tap();
  await expect(p.locator(".msg", { has: p.locator("img.att") }).last().getByTestId("quote")).toContainText(t1);
  await expect(p.getByTestId("reply-bar")).toHaveCount(0);
  // ไฟล์: ล้ม = คืน · เริ่มตอบข้อความอื่นระหว่างรอ = เก็บอันใหม่
  let go = () => {};
  await p.route(/\/api\/files\?/, async (r) => {
    await new Promise<void>((ok) => (go = ok));
    await r.fulfill(full);
  });
  await reply(t1);
  await p.locator("[data-testid=file-input]").setInputFiles(pdf);
  await expect(p.getByTestId("reply-bar")).toHaveCount(0);
  await expect.poll(() => String(go)).toContain("native");
  go();
  await expect(p.getByTestId("reply-bar")).toContainText(t1);
  go = () => {};
  await p.locator("[data-testid=file-input]").setInputFiles(pdf);
  await expect(p.getByTestId("reply-bar")).toHaveCount(0);
  await reply(t2);
  await expect.poll(() => String(go)).toContain("native");
  const failed = p.waitForResponse(/\/api\/files\?/);
  go();
  await failed;
  await expect(p.getByTestId("upload-bar").or(p.locator(".upload-bar"))).toHaveCount(0);
  await expect(p.getByTestId("reply-bar")).toContainText(t2);
  expect(a.errors).toEqual([]);
  await a.ctx.close();
});

test("ต้นฉบับยังไม่โหลด: แตะตัวอย่าง = โหลดประวัติจนเจอ + ไฮไลต์ · หลุดกลางส่ง = ส่งซ้ำแล้วยังตอบกลับข้อความเดิม", async () => {
  const s = await open("rr2");
  const tag = Date.now().toString(36);
  const id = await post(s.page, { content: `เก่ามาก ${tag}` });
  for (let i = 0; i < 6; i++) await post(s.page, { content: `คั่น ${i} ${tag}` });
  await post(s.page, { content: `ตอบของเก่า ${tag}`, reply_to: id });
  await s.ctx.close();
  let drop = true;
  const a = await open("rr1", {
    before: (p) =>
      p.routeWebSocket(/\/api\/rt\//, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          if (drop && (JSON.parse(String(m)) as { t: string }).t === "send") {
            drop = false;
            return void ws.close();
          }
          server.send(m);
        });
        server.onMessage((m) => {
          const j = JSON.parse(String(m)) as { t: string; history?: unknown[] };
          if (j.t === "hello") j.history = j.history!.slice(-3);
          ws.send(JSON.stringify(j));
        });
      }),
  });
  await expect(bubble(a.page, `ตอบของเก่า ${tag}`)).toBeVisible();
  await a.page.reload(); // แคชในเครื่องอาจมีของครบ → เริ่มจาก hello ที่ตัดแล้ว
  const q = bubble(a.page, `ตอบของเก่า ${tag}`).getByTestId("quote");
  await q.tap();
  await expect(a.page.locator(".msg.flash")).toContainText(`เก่ามาก ${tag}`);
  await expect(a.page.locator(".msg.flash")).toBeInViewport();
  await finger(a.page, bubble(a.page, `คั่น 3 ${tag}`).locator(".bubble"), { dx: 90 });
  await expect(a.page.getByTestId("reply-bar")).toContainText(`คั่น 3 ${tag}`);
  await say(a.page, `ส่งตอนหลุด ${tag}`);
  const sent = a.page.locator(".msg[data-mid]", { hasText: `ส่งตอนหลุด ${tag}` });
  await expect(sent.getByTestId("quote")).toContainText(`คั่น 3 ${tag}`, { timeout: 15_000 });
  expect(drop).toBe(false);
  expect(a.errors).toEqual([]);
  await a.ctx.close();
});

/** ฉากเดียวกันทุกภาษา: ตัวหนังสือยาว + รูป + เสียงเป็นต้นฉบับ */
let scene: { long: string; re: string } | null = null;
async function mkScene() {
  if (scene) return scene;
  const b = await open("rr2");
  const long = "คืนนี้ลงแรงก์กันไหม สองทุ่มครึ่งเจอกันในห้องเดิม ใครมาช้าเลี้ยงชานมไข่มุก 🎮 https://example.com/very-long-link-without-any-break-1234567890";
  const id = await post(b.page, { content: long });
  await b.ctx.close();
  const a = await open("rr1");
  await post(a.page, { content: "ได้เลย เดี๋ยวเปิดห้องให้", reply_to: id });
  const m = bubble(a.page, "คืนนี้ลงแรงก์");
  await finger(a.page, m.locator(".bubble"), { ms: 700 });
  await a.page.getByTestId("react-bar").getByRole("button", { name: "👍" }).tap();
  await expect(m.getByTestId("react-pill")).toBeVisible();
  await a.ctx.close();
  return (scene = { long, re: "ได้เลย เดี๋ยวเปิดห้องให้" });
}
for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`หน้าจอ ${lang}: 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async () => {
    await mkScene();
    for (const [width, zoom] of [[320, 1], [320, 1.5], [360, 1], [360, 1.5]] as const) {
      const tag = `${lang}-${width}-${zoom * 100}`;
      const a = await open("rr1", { lang, zoom, width, dpr: 2 });
      const p = a.page;
      const fits = async (what: string) => {
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${what}`).toBe(true);
        expect(await p.locator(".msgs").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${tag} ${what} msgs`).toBe(true);
      };
      const m = bubble(p, "คืนนี้ลงแรงก์");
      await expect(bubble(p, scene!.re).getByTestId("quote")).toBeVisible();
      await fits("ห้อง");
      await expect(m.getByTestId("react-pill")).toBeVisible();
      // วัดสองกล่องในเฟรมเดียวกัน (ห้องอาจเลื่อนไปล่างสุดระหว่างวัดทีละกล่อง)
      const gap = await m.evaluate((e) => {
        const pill = e.querySelector("[data-testid=react-pill]")!.getBoundingClientRect();
        return e.querySelector(".stamp")!.getBoundingClientRect().y + 2 - (pill.y + pill.height / 2);
      });
      expect(gap, tag).toBeGreaterThan(0);
      await p.screenshot({ path: `${SHOTS}/room-${tag}.png` });
      await finger(p, m.locator(".bubble"), { ms: 700 });
      const sheet = p.getByTestId("msg-sheet");
      await expect(sheet).toBeVisible();
      for (const b of await sheet.locator("button").all()) {
        const bb = (await b.boundingBox())!;
        expect(Math.min(bb.height, bb.width), tag).toBeGreaterThanOrEqual(43.9);
        expect(bb.x, tag).toBeGreaterThanOrEqual(0);
        expect(bb.x + bb.width, tag).toBeLessThanOrEqual(width);
        expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${tag} ${await b.textContent()}`).toBe(true);
      }
      await p.screenshot({ path: `${SHOTS}/sheet-${tag}.png` });
      await p.getByTestId("react-more").tap();
      for (const b of await p.getByTestId("react-all").locator("button").all()) expect((await b.boundingBox())!.width, tag).toBeGreaterThanOrEqual(43.9);
      await p.screenshot({ path: `${SHOTS}/more-${tag}.png` });
      await p.getByTestId("sheet-reply").tap();
      await expect(p.getByTestId("reply-bar")).toBeVisible();
      await fits("แถบตอบกลับ");
      await p.screenshot({ path: `${SHOTS}/bar-${tag}.png` });
      await m.getByTestId("react-pill").tap();
      await expect(p.getByTestId("react-sheet").locator("li")).toHaveCount(1);
      await p.screenshot({ path: `${SHOTS}/who-${tag}.png` });
      expect(a.errors).toEqual([]);
      await a.ctx.close();
    }
  });
