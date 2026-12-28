/**
 * #msg-pin-star (issue #208 PR 1): ปัก → อีกฝั่งเห็นสด → แตะไปที่ข้อความ · เกิน 3 = บอก · ลบ = หมุดหาย · ติดดาว → หน้ารวม → ไปที่ข้อความ · เอาดาวออก
 * คู่ ps1 ↔ ps2 (serial ในไฟล์) · 320/360 px × 100/150% × 6 ภาษา → docs/review/msg-pin-star/ (ไม่ track)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/msg-pin-star";
test.describe.configure({ mode: "serial" });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { psDm: string }).psDm;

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

async function open(who: "ps1" | "ps2", o: { lang?: string; zoom?: number; width?: number; dpr?: number; before?: (p: Page) => Promise<void> } = {}) {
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

const msg = (p: Page, text: string) => p.locator(".msg[data-mid]", { hasText: text }).last();
async function sheet(p: Page, m: Locator) {
  await m.scrollIntoViewIfNeeded();
  await m.locator(".bubble").click({ button: "right" });
  await expect(p.getByTestId("sheet-star")).toBeVisible();
}
const act = async (p: Page, text: string, item: "sheet-pin" | "sheet-star") => {
  await sheet(p, msg(p, text));
  await p.getByTestId(item).tap();
  await expect(p.getByTestId(item)).toHaveCount(0);
};
/** ปิดแผ่นหมุดด้วยปุ่มปิด (มือถือไม่มี Esc) แล้วรอให้หายก่อนไปต่อ */
async function closePins(p: Page) {
  await p.getByTestId("pins-sheet").locator(".sheet-actions .btn").tap();
  await expect(p.getByTestId("pins-sheet")).toHaveCount(0);
}
/** เลิกปักทั้งหมด (เทสต์ถัดไปเริ่มสะอาด) */
async function clearPins(p: Page) {
  await p.waitForTimeout(500);
  while (await p.getByTestId("pin-bar").count()) {
    const n = Number(await p.getByTestId("pin-more").innerText());
    await p.getByTestId("pin-more").tap();
    await p.getByTestId("pin-remove").first().tap();
    if (n > 1) {
      await expect(p.getByTestId("pins-sheet").locator("li")).toHaveCount(n - 1);
      await closePins(p);
    } else await expect(p.getByTestId("pin-bar")).toHaveCount(0);
  }
}

test("ปักหมุด: อีกฝั่งเห็นสด · แตะ = ไปที่ข้อความ · ตัวที่ 4 = บอก · ย้อนกลับปิดแผ่นก่อน · อีกฝั่งเลิกปักได้ · ลบข้อความ = หมุดหาย", async () => {
  const [a, b] = [await open("ps1"), await open("ps2")];
  const w = Date.now().toString(36);
  for (let i = 1; i <= 4; i++) await post(a.page, { content: `นัด${i} ${w}` });
  for (let i = 0; i < 6; i++) await post(b.page, { content: `คั่น ${i}\n\n\n\n\n${w}` });
  await expect(msg(a.page, `นัด4 ${w}`)).toHaveCount(1);
  await expect(msg(b.page, `นัด4 ${w}`)).toHaveCount(1); // อีกฝั่งเชื่อมต่อแล้ว = รู้รายการหมุดแล้ว
  await clearPins(b.page); // รอบซ้ำ: ไม่มีหมุดที่รอบก่อนทิ้งไว้
  await act(a.page, `นัด1 ${w}`, "sheet-pin");
  const bar = b.page.getByTestId("pin-bar");
  await expect(bar).toContainText(`นัด1 ${w}`);
  await act(a.page, `นัด2 ${w}`, "sheet-pin");
  await act(a.page, `นัด3 ${w}`, "sheet-pin");
  await expect(bar).toContainText(`นัด3 ${w}`);
  await act(a.page, `นัด4 ${w}`, "sheet-pin");
  await expect(a.page.getByText("ปักได้สูงสุด 3 ข้อความ")).toBeVisible();
  await b.page.getByRole("button", { name: "ไปที่ข้อความล่าสุด" }).or(b.page.locator(".composer textarea")).first().tap();
  await bar.locator(".quote").tap();
  await expect(b.page.locator(".msg.flash")).toContainText(`นัด3 ${w}`);
  await expect(b.page.locator(".msg.flash")).toBeInViewport();
  await b.page.getByTestId("pin-more").tap();
  await expect(b.page.getByTestId("pins-sheet").locator("li")).toHaveCount(3);
  await b.page.goBack();
  await expect(b.page.getByTestId("pins-sheet")).toHaveCount(0);
  expect(b.page.url()).toContain(encodeURIComponent(room()));
  await b.page.getByTestId("pin-more").tap();
  await b.page.getByTestId("pin-remove").first().tap();
  await expect(a.page.getByTestId("pin-bar")).toContainText(`นัด2 ${w}`);
  await closePins(b.page);
  await sheet(a.page, msg(a.page, `นัด2 ${w}`));
  a.page.once("dialog", (d) => void d.accept());
  await a.page.locator(".sheet-item.danger").tap();
  await expect(bar).toContainText(`นัด1 ${w}`);
  await clearPins(b.page);
  await expect(a.page.getByTestId("pin-bar")).toHaveCount(0);
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("ติดดาว: อีกฝั่งไม่เห็น · หน้ารวมจากหน้าแชท → ไปที่ข้อความ · โหลดห้องใหม่ดาวยังอยู่ · เอาออก/ลบ = หายจากรายการ", async () => {
  const [a, b] = [await open("ps1"), await open("ps2")];
  const w = Date.now().toString(36);
  await b.page.waitForTimeout(10_200); // เพดานส่งของห้อง (เทสต์ก่อนหน้าเพิ่งส่ง)
  await post(b.page, { content: `เก็บไว้ ${w}` });
  const gone = await post(b.page, { content: `จะลบ ${w}` });
  for (let i = 0; i < 6; i++) await post(b.page, { content: `คั่น ${i}\n\n\n\n\n${w}` });
  await act(a.page, `เก็บไว้ ${w}`, "sheet-star");
  await expect(msg(a.page, `เก็บไว้ ${w}`).getByTestId("msg-star")).toHaveCount(1);
  await act(a.page, `จะลบ ${w}`, "sheet-star");
  await a.page.reload();
  await expect(msg(a.page, `จะลบ ${w}`).getByTestId("msg-star")).toHaveCount(1);
  await expect(b.page.getByTestId("msg-star")).toHaveCount(0);
  await a.page.goto(`${BASE}/home`);
  await a.page.getByTestId("starred-link").tap();
  const rows = a.page.getByTestId("star-row");
  await expect(rows.filter({ hasText: w })).toHaveCount(2);
  await rows.filter({ hasText: `เก็บไว้ ${w}` }).locator("a").tap();
  await expect(a.page.locator(".msg.flash")).toContainText(`เก็บไว้ ${w}`);
  await expect(a.page.locator(".msg.flash")).toBeInViewport();
  expect(new URL(a.page.url()).search).toBe("");
  await b.page.evaluate(
    ([r, id]) =>
      new Promise<void>((ok) => {
        const s = new WebSocket(`wss://${location.host}/chat/api/rt/${encodeURIComponent(r)}?cl=1`);
        s.onmessage = (e) => {
          const m = JSON.parse(e.data as string) as { t: string };
          if (m.t === "hello") s.send(JSON.stringify({ t: "delete", id }));
          if (m.t === "update") {
            s.close();
            ok();
          }
        };
      }),
    [room(), gone] as const,
  );
  await a.page.goto(`${BASE}/starred`);
  await expect(rows.filter({ hasText: w })).toHaveCount(1);
  await rows.filter({ hasText: w }).getByTestId("star-remove").tap();
  await expect(rows.filter({ hasText: w })).toHaveCount(0);
  await a.page.reload();
  await expect(a.page.getByTestId("stars-empty")).toBeVisible();
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

let seeded = false;
for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`หน้าจอหมุด/ดาว ${lang}: 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async () => {
    const long = "ตารางซ้อมคืนนี้สองทุ่ม เจอกันในห้องเสียง Meet at 8pm in the voice room, bring your squad";
    if (!seeded) {
      const s = await open("ps1");
      for (const c of ["รหัสห้องแข่ง ABC-123", long]) {
        await post(s.page, { content: c });
        await act(s.page, c, "sheet-pin");
        await act(s.page, c, "sheet-star");
      }
      await s.ctx.close();
      seeded = true;
    }
    for (const [width, zoom] of [[320, 1], [320, 1.5], [360, 1], [360, 1.5]] as const) {
      const tag = `${lang}-${width}-${zoom * 100}`;
      const a = await open("ps1", { lang, zoom, width, dpr: 2 });
      const p = a.page;
      const fits = async (scope: Locator, what: string) => {
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${what}`).toBe(true);
        for (const x of await scope.locator("button:visible, a:visible").all()) {
          const bb = (await x.boundingBox())!;
          expect(Math.min(bb.width, bb.height), `${tag} ${what}`).toBeGreaterThanOrEqual(43.9);
          expect(bb.x + bb.width, `${tag} ${what}`).toBeLessThanOrEqual(width + 0.5);
        }
      };
      await expect(p.getByTestId("pin-bar")).toBeVisible();
      await expect(p.getByTestId("msg-star").first()).toBeAttached();
      await fits(p.getByTestId("pin-bar"), "แถบ");
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${SHOTS}/bar-${tag}.png` });
      await p.getByTestId("pin-more").tap();
      await fits(p.getByTestId("pins-sheet"), "แผ่นหมุด");
      await p.screenshot({ path: `${SHOTS}/pins-${tag}.png` });
      await closePins(p);
      await sheet(p, msg(p, long));
      await p.screenshot({ path: `${SHOTS}/menu-${tag}.png` });
      await p.goto(`${BASE}/starred`);
      await expect(p.getByTestId("star-row")).toHaveCount(2);
      await fits(p.locator("main"), "หน้าดาว");
      await p.screenshot({ path: `${SHOTS}/stars-${tag}.png` });
      await p.goto(`${BASE}/home`);
      await expect(p.getByTestId("starred-link")).toBeInViewport({ ratio: 1 });
      const star = (await p.getByTestId("starred-link").boundingBox())!;
      expect(Math.min(star.width, star.height), tag).toBeGreaterThanOrEqual(43.9);
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} หัวหน้าแชท`).toBe(true);
      const last = (await p.locator("header.app-top > *:visible").last().boundingBox())!;
      expect(last.x + last.width, `${tag} หัวหน้าแชท`).toBeLessThanOrEqual(width + 0.5);
      await p.screenshot({ path: `${SHOTS}/home-${tag}.png` });
      expect(a.errors).toEqual([]);
      await a.ctx.close();
    }
  });

test("แผ่นหมุด: Esc ปิดได้แม้หน้าเพิ่งวาดใหม่ · เลิกปักตัวสุดท้ายแล้วมีคนปักใหม่ = แผ่นไม่เด้งเอง", async () => {
  const [a, b] = [await open("ps1"), await open("ps2")];
  const w = `esc${Date.now().toString(36)}`;
  for (const i of [1, 2]) await post(a.page, { content: `${w}-${i}` });
  await expect(msg(b.page, `${w}-2`)).toHaveCount(1);
  await clearPins(b.page);
  const bar = b.page.getByTestId("pin-bar");
  const pinned = b.page.getByTestId("pins-sheet");
  for (const i of [1, 2]) await act(a.page, `${w}-${i}`, "sheet-pin");
  await expect(b.page.getByTestId("pin-more")).toHaveText(/2/);
  // เครื่องช้า: Esc มาถึงติดกับการวาดรายการใหม่ (เดิมแผ่นค้าง)
  await (await b.ctx.newCDPSession(b.page)).send("Emulation.setCPUThrottlingRate", { rate: 3 });
  await b.page.getByTestId("pin-more").tap();
  await b.page.getByTestId("pin-remove").first().tap();
  await expect(a.page.getByTestId("pin-bar")).toContainText(`${w}-1`);
  await b.page.keyboard.press("Escape");
  await expect(pinned).toHaveCount(0);
  await b.page.getByTestId("pin-more").tap();
  await b.page.getByTestId("pin-remove").first().tap();
  await expect(bar).toHaveCount(0);
  await act(a.page, `${w}-2`, "sheet-pin");
  await expect(bar).toContainText(`${w}-2`);
  await expect(pinned).toHaveCount(0);
  await clearPins(b.page);
  await a.ctx.close();
  await b.ctx.close();
});
