/**
 * #room-header-fit (superapp-74) — หัวห้องแชท: 360/390/412/1280 × 6 ภาษา × ห้อง 1:1 / กลุ่ม / ช่อง / AI
 * - บรรทัดสถานะไม่ถูกตัด (scrollWidth ≤ clientWidth · ไม่มี …) · ชื่อ 1 บรรทัด
 * - ปุ่มทุกปุ่ม ≥ 44px · แตะรูป/ชื่อ: 1:1 = โปรไฟล์ · กลุ่ม = ข้อมูลกลุ่ม (รายชื่อสมาชิก)
 * - ภาพก่อน/หลัง 360/412: SHOT_PREFIX=before (รันบนโค้ดเดิม) / after
 */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/room-header-fit";
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
const WIDTHS = [360, 390, 412, 1280];
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; channel: string | null };
const room = (r: string) => `${BASE}/chat/c/${encodeURIComponent(r)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม — Chromium");
  browser = await chromium.launch();
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

async function ctxFor(locale: string, width: number) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 800 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  return ctx;
}

/** ตรวจหัวห้องที่เปิดอยู่ · คืนข้อความสถานะ */
async function checkHead(page: Page, what: string) {
  const head = page.locator("h1.room-head").first();
  await expect(head, what).toBeVisible();
  const r = await head.evaluate((h) => {
    const name = h.querySelector<HTMLElement>(".room-head-name")!;
    const st = h.querySelector<HTMLElement>(".room-head-status");
    const lh = parseFloat(getComputedStyle(name).lineHeight) || 20;
    const btns = [...(h.closest("header")?.querySelectorAll<HTMLElement>(".room-actions button, .room-head-hit") ?? [])]
      .filter((b) => b.offsetParent !== null)
      .map((b) => {
        const x = b.getBoundingClientRect();
        return { label: b.getAttribute("aria-label") ?? b.className, w: x.width, h: x.height };
      });
    const hb = h.closest("header")!.getBoundingClientRect();
    const right = Math.max(...[...h.closest("header")!.children].map((c) => c.getBoundingClientRect().right));
    return {
      nameOneLine: name.getBoundingClientRect().height <= lh * 1.5,
      status: st?.textContent ?? null,
      statusFits: st ? st.scrollWidth <= st.clientWidth + 1 : true,
      btns,
      headerFits: right <= hb.right + 1,
    };
  });
  expect(r.nameOneLine, `${what}: ชื่อ 1 บรรทัด`).toBe(true);
  expect(r.statusFits, `${what}: สถานะไม่ถูกตัด "${r.status}"`).toBe(true);
  expect(r.status ?? "", `${what}: ไม่มี …`).not.toContain("…");
  expect(r.headerFits, `${what}: ปุ่มไม่ล้นจอ`).toBe(true);
  for (const b of r.btns) {
    expect(b.w, `${what}: ${b.label} กว้าง ≥44`).toBeGreaterThanOrEqual(44);
    expect(b.h, `${what}: ${b.label} สูง ≥44`).toBeGreaterThanOrEqual(43.5);
  }
  return r.status;
}

for (const width of WIDTHS) {
  test(`${width}px × 6 ภาษา: สถานะไม่ตัด · ปุ่ม ≥44 · ชื่อ 1 บรรทัด (1:1 · กลุ่ม · ช่อง · AI)`, async () => {
    const d = data();
    for (const locale of LOCALES) {
      const ctx = await ctxFor(locale, width);
      const page = await ctx.newPage();
      await page.goto(room(d.dm));
      await checkHead(page, `${locale} 1:1`);
      await page.goto(room(d.group));
      const g = await checkHead(page, `${locale} กลุ่ม`);
      expect(g, `${locale} กลุ่ม: มีจำนวนคน + ออนไลน์`).toMatch(/\d.*\d|\d/);
      if (d.channel) {
        await page.goto(room(d.channel));
        await checkHead(page, `${locale} ช่อง`);
      }
      await page.goto(`${BASE}/chat/support`);
      const ai = await checkHead(page, `${locale} AI`);
      expect(ai).toBeTruthy(); // ออนไลน์
      await expect(page.locator('[data-testid="asst-call"]')).toBeVisible(); // คงปุ่มคอล/เสียง
      await ctx.close();
    }
  });
}

test("แตะรูป/ชื่อ: 1:1 → โปรไฟล์ · กลุ่ม → ข้อมูลกลุ่ม · สถานะกลุ่ม N คน · ออนไลน์ M · ออนไลน์ = จุดเขียว", async () => {
  const d = data();
  const ctx = await ctxFor("th", 360);
  const page = await ctx.newPage();
  await page.goto(room(d.group));
  await expect(page.locator('[data-testid="room-status"]')).toHaveText(/^\d+ คน · ออนไลน์ \d+$/);
  await page.locator('[data-testid="room-head-open"]').click();
  await expect(page.locator(".menu-sheet, .menu-pop, [role=dialog]").filter({ hasText: "Nok" }).first()).toBeVisible();
  await page.goto(room(d.dm));
  await page.locator('[data-testid="room-head-open"]').click();
  await expect(page).toHaveURL(/\/chat\/u\//);
  await page.goto(`${BASE}/chat/support`);
  const st = page.locator('[data-testid="room-status"]');
  await expect(st).toHaveText("ออนไลน์");
  await expect(st.locator(".room-head-dot")).toBeVisible();
  await ctx.close();
});

for (const width of [360, 412]) {
  test(`ภาพ ${width}px (1:1 · กลุ่ม · AI)`, async () => {
    const d = data();
    const prefix = process.env.SHOT_PREFIX ?? "after";
    const ctx = await ctxFor("th", width);
    const page = await ctx.newPage();
    for (const [name, url] of [["dm", room(d.dm)], ["group", room(d.group)], ["ai", `${BASE}/chat/support`]] as const) {
      await page.goto(url);
      await page.locator("header.app-top").first().waitFor();
      await page.waitForTimeout(300);
      await page.locator("header.app-top").first().screenshot({ path: `${SHOTS}/${prefix}-${name}-${width}.png` });
    }
    await ctx.close();
  });
}
