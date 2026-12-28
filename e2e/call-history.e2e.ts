/**
 * #call-history (issue #202): โทร → รับ → คุย → วาง = การ์ดสายที่คุยจบทั้งสองฝั่ง (โทรออก/สายเข้า + ความยาว) · โหลดหน้าใหม่ยังอยู่
 * ภาพ 360px ไทย/อังกฤษ ตัวหนังสือ 100% / 150% (textZoom แบบ WebView) → docs/review/call-history/ (ไม่ track)
 * Chromium + ไมค์จำลอง · คู่ ch1 → ch2 (serial · แยกจากคู่อื่น)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { chDm: string }).chDm)}`;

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

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (ไมค์จำลอง) — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "ch1" | "ch2", lang = "th", zoom = 1, width = 384) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 760 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  await ctx.addInitScript(textZoom, zoom);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}${dmPath()}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page, errors };
}

test("โทร → รับ → คุย → วาง = การ์ดทั้งสองฝั่ง · โหลดใหม่ยังอยู่ · ไม่ขึ้นว่าไม่ได้รับ · ภาพ 360px", async () => {
  test.setTimeout(120_000);
  const callee = await open("ch2");
  const caller = await open("ch1");
  await expect(caller.page.locator(".peer-status")).toHaveText("ออนไลน์", { timeout: 10_000 });
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".call-overlay")).toContainText("สายเรียกเข้า", { timeout: 10_000 });
  await callee.page.getByRole("button", { name: "รับสาย" }).click();
  for (const p of [caller.page, callee.page]) await expect(p.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 20_000 });
  await caller.page.waitForTimeout(2_200); // คุยสักครู่ → ความยาว ≥ 0:02
  await caller.page.locator(".call-overlay").getByRole("button", { name: "วางสาย" }).click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  const out = caller.page.getByTestId("call-log").last();
  const inn = callee.page.getByTestId("call-log").last();
  await expect(out).toContainText("โทรออก", { timeout: 10_000 });
  await expect(inn).toContainText("สายเข้า", { timeout: 10_000 });
  for (const c of [out, inn]) await expect(c).toContainText(/0:0[2-9]/);
  await expect(inn.getByRole("button", { name: "โทรกลับ" })).toBeVisible();
  // ไม่ใช่การ์ดสายที่ไม่ได้รับ
  for (const p of [caller.page, callee.page]) await expect(p.locator(".call-card:not(.log)")).toHaveCount(0);
  // โหลดหน้าใหม่ยังอยู่
  for (const p of [caller.page, callee.page]) {
    await p.reload();
    await p.waitForSelector(".composer textarea");
    await expect(p.getByTestId("call-log")).toHaveCount(1);
  }
  await expect(callee.page.getByTestId("call-log")).toContainText("สายเข้า");
  expect([...caller.errors, ...callee.errors]).toEqual([]);
  await caller.ctx.close();
  await callee.ctx.close();

  // ภาพ 360px: ไทย/อังกฤษ × ตัวหนังสือ 100% / 150% (ฝั่งรับ) · การ์ดต้องไม่ล้นจอ ปุ่มโทรกลับ ≥ 44 px
  for (const lang of ["th", "en"])
    for (const zoom of [1, 1.5]) {
      const v = await open("ch2", lang, zoom, 360);
      const card = v.page.getByTestId("call-log").last();
      await expect(card).toBeVisible();
      await expect(card).toContainText(lang === "th" ? "สายเข้า" : "Incoming call");
      const box = (await card.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      const btn = (await card.locator(".btn-sm").boundingBox())!;
      expect(btn.height).toBeGreaterThanOrEqual(44);
      expect(btn.x + btn.width).toBeLessThanOrEqual(360);
      expect(await v.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      await v.page.screenshot({ path: `docs/review/call-history/${lang}-${zoom * 100}.png` });
      await v.ctx.close();
    }
});
