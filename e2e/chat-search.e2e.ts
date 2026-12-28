/**
 * #chat-search (issue #207 PR 2): เมนูห้อง → ค้นหา → รายการ → ไปที่ข้อความ + ไฮไลต์ · ขึ้น/ลง · ลบระหว่างเปิดผล · ช่วงเก่าที่ยังไม่โหลด → ข้อความล่าสุด
 * ใช้คู่ cs1 ↔ cs2 (serial ในไฟล์ · คำค้นมีรหัสสุ่ม ไม่ชนเทสต์อื่น) · 320/360 px × 100/150% × 6 ภาษา → docs/review/chat-search/ (ไม่ track)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/chat-search";
test.describe.configure({ mode: "serial" });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { csDm: string }).csDm;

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

async function open(who: "cs1" | "cs2" | "fit1", o: { lang?: string; zoom?: number; width?: number; dpr?: number; before?: (p: Page) => Promise<void>; room?: string } = {}) {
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

async function openSearch(p: Page) {
  await p.locator("header .menu > button").tap();
  await p.getByTestId("menu-search").tap();
  await expect(p.getByTestId("chat-search").locator("input")).toBeFocused();
}

test("ค้น → รายการใหม่ก่อน → ไปที่ข้อความ + ไฮไลต์ · เก่ากว่า/ใหม่กว่า · อีกฝั่งลบ = หายจากผล · ปิดแล้วไฮไลต์หาย · ย้อนกลับ/Esc ปิด", async () => {
  const [a, b] = [await open("cs1"), await open("cs2")];
  const w = `สนาม${Date.now().toString(36)}`;
  await post(b.page, { content: `เจอกันที่${w.toUpperCase()}คืนนี้` });
  await post(b.page, { content: "คั่นกลาง" });
  const last = await post(b.page, { content: `ยกเลิก${w}แล้ว` });
  const p = a.page;
  await openSearch(p);
  const box = p.getByTestId("chat-search");
  await box.locator("input").fill("ส");
  await expect(box).toContainText("อย่างน้อย 2 ตัวอักษร");
  await box.locator("input").fill(w);
  const list = p.getByTestId("search-list");
  await expect(list.locator("li")).toHaveCount(2);
  await expect(list.locator("li").first()).toContainText(`ยกเลิก${w}แล้ว`);
  await expect(list.locator("mark")).toHaveCount(2);
  await list.locator("li button").first().tap();
  await expect(list).toHaveCount(0);
  await expect(p.locator(".msg.flash")).toContainText(`ยกเลิก${w}`);
  await expect(p.locator(".msg.flash mark")).toHaveText(w);
  await expect(p.getByTestId("search-count")).toHaveText("1 จาก 2");
  await p.getByTestId("search-older").tap();
  await expect(p.locator(".msg.flash mark")).toHaveText(w.toUpperCase());
  await expect(p.locator(".msg.flash")).toBeInViewport();
  await expect(p.getByTestId("search-older")).toBeDisabled();
  await p.getByTestId("search-newer").tap();
  await expect(p.getByTestId("search-count")).toHaveText("1 จาก 2");
  // อีกฝั่งลบข้อความที่อยู่ในผล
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
    [room(), last] as const,
  );
  await p.getByTestId("search-count").tap();
  await expect(list.locator("li")).toHaveCount(1);
  await expect(list).not.toContainText("ยกเลิก");
  await box.locator("input").fill(`ไม่มี${w}`);
  await expect(box).toContainText("ไม่พบข้อความ");
  await p.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(p.locator(".msgs mark")).toHaveCount(0);
  await openSearch(p);
  await p.goBack();
  await expect(box).toHaveCount(0);
  expect(p.url()).toContain(encodeURIComponent(room()));
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("ผลอยู่ไกล: เปิดเฉพาะช่วงรอบข้อความ · ข้อความใหม่ไม่แทรกกลาง · โหลดถัดไป · ไปล่าสุด · ส่งเอง = กลับล่าสุด · คำค้นไม่อยู่ใน URL", async () => {
  test.setTimeout(120_000);
  const s = await open("cs2");
  const w = `ไกล${Date.now().toString(36)}`;
  await post(s.page, { content: `เป้าหมาย ${w}` });
  for (let i = 0; i < 32; i++) {
    if (i % 8 === 7) await s.page.waitForTimeout(10_200); // เพดานส่งของห้อง
    await post(s.page, { content: `คั่น${i} ท้ายสุด` });
  }
  const urls: string[] = [];
  const a = await open("cs1", {
    before: async (p) => {
      p.on("request", (r) => urls.push(r.url()));
      await p.routeWebSocket(/\/api\/rt\//, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          const j = JSON.parse(String(m)) as { t: string; to?: number };
          // จำลองห้องยาว: ขอช่วงต่อเนื่องแล้วยังไม่ถึงข้อความเป้าหมาย
          if (j.t === "history" && j.to) return ws.send(JSON.stringify({ t: "history", messages: [] }));
          server.send(m);
        });
        server.onMessage((m) => {
          const j = JSON.parse(String(m)) as { t: string; history?: unknown[] };
          if (j.t === "hello") j.history = j.history!.slice(-5);
          ws.send(JSON.stringify(j));
        });
      });
    },
  });
  const p = a.page;
  await expect(p.locator(".msgs")).toContainText("คั่น31");
  await openSearch(p);
  await p.getByTestId("chat-search").locator("input").fill(w);
  await p.getByTestId("search-list").locator("li button").first().tap();
  await expect(p.locator(".msg.flash")).toContainText(w);
  await expect(p.locator(".msg.flash")).toBeInViewport();
  await expect(p.getByTestId("window-nav")).toHaveCount(1);
  await expect(p.locator(".msgs")).not.toContainText("คั่น31");
  await post(s.page, { content: `ใหม่เข้ามา ${w}x` });
  await p.waitForTimeout(700);
  await expect(p.locator(".msgs")).not.toContainText("ใหม่เข้ามา");
  await p.getByTestId("window-nav").getByRole("button", { name: "โหลดข้อความถัดไป" }).click();
  await expect(p.locator(".msgs")).toContainText("ใหม่เข้ามา");
  await expect(p.getByTestId("window-nav")).toHaveCount(0); // ถึงล่าสุดแล้ว = ต่อสดตามปกติ
  const order = await p.locator(".msg .text").allTextContents();
  const nums = order.map((t) => t.match(/คั่น(\d+)/)?.[1]).filter(Boolean).map(Number);
  expect(nums).toEqual(Array.from({ length: 32 }, (_, i) => i));
  // อีกรอบ: ไปล่าสุด + ส่งเองจากช่วงเก่า
  await p.reload();
  await openSearch(p);
  await p.getByTestId("chat-search").locator("input").fill(`หมาย ${w}`);
  await p.getByTestId("search-list").locator("li button").first().tap();
  await expect(p.getByTestId("window-nav")).toHaveCount(1);
  await p.locator(".composer textarea").fill(`ส่งจากช่วงเก่า ${w}`);
  await p.locator(".composer button[type=submit]").click();
  await expect(p.getByTestId("window-nav")).toHaveCount(0);
  await expect(p.locator(".msg[data-mid]", { hasText: `ส่งจากช่วงเก่า ${w}` })).toBeInViewport();
  expect(urls.filter((x) => decodeURIComponent(x).includes(w))).toEqual([]);
  expect(a.errors).toEqual([]);
  await a.ctx.close();
  await s.ctx.close();
});

test("ห้องเซิร์ฟเวอร์: จอแคบ = เมนู ⋯ (ค้นหา + ติดตาม) · จอกว้าง = ปุ่มบนหัวห้อง", async () => {
  const channel = (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { fitChannel: string }).fitChannel;
  const narrow = await open("fit1", { room: channel, width: 320 });
  await expect(narrow.page.locator("header .hdr-wide:visible")).toHaveCount(0);
  await narrow.page.locator("header .menu > button").tap();
  await expect(narrow.page.locator("header .menu-pop > *")).toHaveCount(3); // ค้นหา · รูปรวม (#room-media) · ติดตาม
  await narrow.page.getByTestId("menu-search").tap();
  await expect(narrow.page.getByTestId("chat-search").locator("input")).toBeFocused();
  await narrow.ctx.close();
  const wide = await open("fit1", { room: channel, width: 800 });
  await expect(wide.page.locator("header .hdr-more")).toBeHidden();
  await wide.page.getByRole("button", { name: "ค้นหาในห้อง" }).tap();
  await expect(wide.page.getByTestId("chat-search").locator("input")).toBeFocused();
  await wide.ctx.close();
});

let seeded = false;
for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`หน้าจอค้นหา ${lang}: 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async () => {
    if (!seeded) {
      const b = await open("cs2");
      for (const c of ["ตารางแข่งรอบคัดเลือกอยู่ในลิงก์นี้ https://example.com/bracket/very-long-path-1234567890", "รอบคัดเลือกเลื่อนเป็นสองทุ่ม", "ใครลงรอบคัดเลือกบ้าง"]) await post(b.page, { content: c });
      await b.ctx.close();
      seeded = true;
    }
    for (const [width, zoom] of [[320, 1], [320, 1.5], [360, 1], [360, 1.5]] as const) {
      const tag = `${lang}-${width}-${zoom * 100}`;
      const a = await open(["en", "ko", "vi"].includes(lang) ? "cs2" : "cs1", { lang, zoom, width, dpr: 2 }); // สลับคน: เพดานค้น 30 ครั้ง/นาทีต่อคน
      const p = a.page;
      await openSearch(p);
      const box = p.getByTestId("chat-search");
      const fits = async (what: string) => {
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${what}`).toBe(true);
        for (const b of await box.locator("button:visible").all()) {
          const bb = (await b.boundingBox())!;
          expect(Math.min(bb.width, bb.height), `${tag} ${what}`).toBeGreaterThanOrEqual(43.9);
          expect(bb.x + bb.width, `${tag} ${what}`).toBeLessThanOrEqual(width + 0.5);
        }
      };
      await fits("ว่าง");
      await box.locator("input").fill("รอบคัดเลือก");
      await expect(p.getByTestId("search-list").locator("mark").first()).toBeVisible();
      await fits("รายการ");
      await p.screenshot({ path: `${SHOTS}/list-${tag}.png` });
      await p.getByTestId("search-list").locator("li button").nth(1).tap();
      await expect(p.locator(".msg.flash mark").first()).toBeInViewport();
      await fits("ผล");
      await p.screenshot({ path: `${SHOTS}/hit-${tag}.png` });
      if (width === 360 && zoom === 1) {
      await box.locator("input").fill("ไม่มีคำนี้แน่นอน");
      await expect(p.getByTestId("search-list")).toHaveCount(0);
      await expect(box.locator("[role=status]")).not.toBeEmpty();
      await p.waitForTimeout(900);
      await p.screenshot({ path: `${SHOTS}/none-${tag}.png` });
      }
      expect(a.errors).toEqual([]);
      await a.ctx.close();
    }
  });
