/**
 * #room-media (issue #208 PR 2): เมนูห้อง → รูป/ไฟล์/ลิงก์ · แตะ = ไปที่ข้อความ · ย้อนกลับปิดหน้ารวมก่อน · ลบสด = หาย · ดูเก่ากว่านี้
 * คู่ rm1 ↔ rm2 (serial ในไฟล์) · 320/360 px × 100/150% × 6 ภาษา → docs/review/room-media/ (ไม่ track)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/room-media";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { rmDm: string; fitChannel: string };
const room = () => data().rmDm;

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

async function open(who: "rm1" | "rm2" | "fit1", o: { lang?: string; zoom?: number; width?: number; dpr?: number; room?: string } = {}) {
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
  await page.goto(`${BASE}/c/${encodeURIComponent(o.room ?? room())}`);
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

/** อัปโหลด + ส่ง (จริงผ่าน API เดียวกับหน้าเว็บ) */
async function upload(page: Page, kind: "photo" | "file", name: string): Promise<string> {
  return page.evaluate(
    async ({ r, kind, name }) => {
      const csrf = decodeURIComponent(document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
      let body: Blob = new Blob([`%PDF-1.4\n${name}\n%%EOF`]);
      if (kind === "photo") {
        const c = document.createElement("canvas");
        c.width = c.height = 240;
        const g = c.getContext("2d")!;
        g.fillStyle = `hsl(${[...name].reduce((s, x) => s + x.charCodeAt(0) * 37, 0) % 360} 80% 55%)`;
        g.fillRect(0, 0, 240, 240);
        g.fillStyle = "#fff";
        g.font = "bold 120px sans-serif";
        g.fillText(name.slice(-1), 80, 160);
        body = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"));
      }
      const url = kind === "photo" ? `/chat/api/upload?room=${encodeURIComponent(r)}` : `/chat/api/files?room=${encodeURIComponent(r)}&name=${encodeURIComponent(name)}`;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": kind === "photo" ? "image/png" : "application/octet-stream", "x-csrf-token": csrf }, body });
      const j = (await res.json()) as { key?: string };
      if (!j.key) throw new Error(JSON.stringify(j));
      return j.key;
    },
    { r: room(), kind, name },
  );
}
const openMedia = async (p: Page) => {
  await p.locator("header .menu > button:visible").tap();
  await p.getByTestId("menu-media").tap();
  await expect(p.getByTestId("room-media")).toBeVisible();
};
const wsDelete = (p: Page, id: string) =>
  p.evaluate(
    ([r, id]) =>
      new Promise<void>((ok) => {
        const s = new WebSocket(`wss://${location.host}/chat/api/rt/${encodeURIComponent(r)}?cl=1`);
        s.onmessage = (e) => {
          const m = JSON.parse(e.data as string) as { t: string };
          if (m.t === "hello") s.send(JSON.stringify({ t: "delete", id }));
          if (m.t === "update") ok(s.close());
        };
      }),
    [room(), id] as const,
  );

test("ห้องว่าง = บอกว่ายังไม่มี · ส่งแล้วขึ้นครบ 3 แท็บ · แตะ = ไปที่ข้อความ · ย้อนกลับปิดหน้ารวม ไม่ออกจากห้อง · ลบสด = หาย", async () => {
  const [a, b] = [await open("rm1"), await open("rm2")];
  const items = a.page.getByTestId("media-item");
  await openMedia(a.page);
  await expect(a.page.getByText("ยังไม่มีรูปในห้องนี้")).toBeVisible();
  await a.page.goBack();
  await expect(a.page.getByTestId("room-media")).toHaveCount(0);
  expect(a.page.url()).toContain(encodeURIComponent(room()));

  await post(b.page, { content: "รูปเกม", attachments: [await upload(b.page, "photo", "A"), await upload(b.page, "photo", "B")] });
  await post(b.page, { attachments: [await upload(b.page, "file", "ตารางแข่งรอบชิงชนะเลิศ Weekend Tournament Final Bracket 2026.pdf")] });
  const link = await post(b.page, { content: "กติกาอยู่ที่ https://example.com/rules/very/long/path/that/keeps/going?season=2026 นะ" });
  await post(b.page, { content: "อีกลิงก์ https://example.com/bracket" });
  for (let i = 0; i < 5; i++) await post(b.page, { content: `คั่น ${i}\n\n\n\n\n` });
  await expect(a.page.locator(".msg[data-mid]", { hasText: "คั่น 4" })).toHaveCount(1);

  await openMedia(a.page);
  await expect(items).toHaveCount(2);
  await expect.poll(() => items.locator("img").evaluateAll((l) => (l as HTMLImageElement[]).every((x) => x.complete && x.naturalWidth > 0))).toBe(true);
  await a.page.keyboard.press("Tab"); // ปุ่มปิด
  await a.page.keyboard.press("Tab"); // แท็บที่เลือก
  await a.page.keyboard.press("ArrowRight");
  await expect(a.page.getByTestId("media-file")).toBeFocused();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("ตารางแข่งรอบชิงชนะเลิศ");
  await a.page.getByTestId("media-link").tap();
  await expect(items).toHaveCount(2);
  await expect(items.first().locator("a")).toHaveAttribute("href", `/chat/out?url=${encodeURIComponent("https://example.com/bracket")}`);
  await wsDelete(b.page, link);
  await expect(items).toHaveCount(1);
  await a.page.getByTestId("media-photo").tap();
  await items.first().tap();
  await expect(a.page.getByTestId("room-media")).toHaveCount(0);
  await expect(a.page.locator(".msg.flash")).toContainText("รูปเกม");
  await expect(a.page.locator(".msg.flash")).toBeInViewport();
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("ดูเก่ากว่านี้ · แยกเดือน · โหลดล้ม = ลองใหม่ได้ · ผู้เยาว์: รูปเบลอ/ลิงก์ซ่อน · หมดอายุบอกว่าหมดอายุ", async () => {
  const a = await open("rm1");
  const p = a.page;
  let fail = false;
  const at = (m: number) => Date.UTC(2026, m, 15);
  const it = (n: number, m: number, x: object) => ({ id: `x${n}`, seq: n, author_id: "someone", created_at: at(m), ...x });
  const f = { key: "file/x", name: "เก่า.pdf", ext: "pdf", size: 2048, expires_at: 1, gone: true };
  await p.route("**/shared?**", (r) => {
    if (fail) return ((fail = false), r.fulfill({ status: 500, json: { error: "x" } }));
    const q = new URL(r.request().url()).searchParams;
    const old = q.get("before");
    const items = { photo: [it(9, 5, { photos: ["att/none.webp"], guard: true })], file: [it(8, 5, { files: [f] }), it(7, 5, {})], link: old ? [it(2, 3, { links: ["https://example.com/2"] })] : [it(6, 5, { links: ["https://example.com/6"] }), it(5, 5, { guard: true })] }[q.get("kind")!];
    return r.fulfill({ json: { items, next: q.get("kind") === "link" && !old ? 5 : null } });
  });
  await openMedia(p);
  const items = p.getByTestId("media-item");
  await expect(items).toHaveClass(/blur/);
  await expect(items).toContainText("เปิดรูปไม่ได้แล้ว");
  await p.getByTestId("media-file").tap();
  await expect(items.first()).toContainText("ไฟล์หมดอายุหรือถูกลบแล้ว");
  await expect(items.nth(1)).not.toContainText(".pdf");
  await p.getByTestId("media-link").tap();
  await expect(items).toHaveCount(2);
  await expect(items.nth(1).locator("a")).toHaveCount(0);
  await expect(p.locator(".media-body h3")).toHaveText(["มิถุนายน 2569"]);
  fail = true;
  await p.getByTestId("media-more").tap();
  await p.getByRole("button", { name: "ลองใหม่" }).tap();
  await expect(items).toHaveCount(3);
  await expect(p.locator(".media-body h3")).toHaveText(["มิถุนายน 2569", "เมษายน 2569"]);
  await expect(p.getByTestId("media-more")).toHaveCount(0);
  expect(a.errors).toEqual([]);
  await a.ctx.close();
});

test("ห้องเซิร์ฟเวอร์: จอแคบอยู่ในเมนู ⋯ · จอกว้างเป็นปุ่ม · หัวห้องไม่ล้น", async () => {
  for (const width of [320, 420, 480, 800]) {
    const a = await open("fit1", { room: data().fitChannel, width });
    if (width < 420) await openMedia(a.page);
    else await a.page.getByTestId("media-open").tap();
    await expect(a.page.getByTestId("room-media")).toBeVisible();
    await a.page.getByTestId("media-close").tap();
    await expect(a.page.getByTestId("room-media")).toHaveCount(0);
    for (const x of await a.page.locator("header.app-top > *:visible").all()) {
      const bb = (await x.boundingBox())!;
      expect(bb.x + bb.width, String(width)).toBeLessThanOrEqual(width + 0.5);
    }
    await a.ctx.close();
  }
});

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`หน้าจอ ${lang}: 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async () => {
    for (const [width, zoom] of [[320, 1], [320, 1.5], [360, 1], [360, 1.5]] as const) {
      const tag = `${lang}-${width}-${zoom * 100}`;
      const a = await open("rm1", { lang, zoom, width, dpr: 2 });
      const p = a.page;
      await p.locator("header .menu > button:visible").tap();
      await expect(p.getByTestId("menu-media")).toBeInViewport({ ratio: 1 });
      await p.waitForTimeout(300);
      await p.screenshot({ path: `${SHOTS}/menu-${tag}.png` });
      await p.getByTestId("menu-media").tap();
      for (const k of ["photo", "file", "link"]) {
        await p.getByTestId(`media-${k}`).tap();
        await expect(p.getByTestId("media-item").first()).toBeVisible();
        await p.waitForTimeout(300);
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${k}`).toBe(true);
        expect(await p.locator(".media-body").evaluate((e) => e.scrollWidth <= e.clientWidth), `${tag} ${k}`).toBe(true);
        for (const x of await p.getByTestId("room-media").locator("button:visible, a:visible").all()) {
          const bb = (await x.boundingBox())!;
          expect(Math.min(bb.width, bb.height), `${tag} ${k}`).toBeGreaterThanOrEqual(43.9);
          expect(bb.x + bb.width, `${tag} ${k}`).toBeLessThanOrEqual(width + 0.5);
        }
        await p.screenshot({ path: `${SHOTS}/${k}-${tag}.png` });
      }
      expect(a.errors).toEqual([]);
      await a.ctx.close();
    }
  });
