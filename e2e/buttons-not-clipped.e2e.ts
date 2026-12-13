/**
 * #chat-buttons-not-clipped (Kelvin อนุมัติ 15:14 · แบบเดียวกับ arena-superapp #46 site-check):
 * ปุ่มสำคัญต้องเห็นครบทั้งปุ่ม ทุกขนาดจอที่ e2e รัน (รวมมือถือเล็ก + คีย์บอร์ดเปิด)
 * - เทียบกรอบปุ่มที่เห็นจริง (getBoundingClientRect) กับจอ + กล่องที่ครอบทุกชั้นที่ตัดเนื้อหา (overflow ≠ visible)
 *   + จุดกลางปุ่มต้องกดได้จริง (elementFromPoint = ปุ่มเอง ไม่ถูกอะไรทับ) · ไม่ใช้ภาพ
 * - ปุ่ม: รับสาย/ปฏิเสธ (จอสายเข้าเต็มจอ + สายเข้าในห้อง) · วางสาย · ปิดไมค์ · กล้อง · ส่งข้อความ
 * - สายจำลองระหว่างบัญชีทดสอบ ka ↔ kb (ไม่โทรหาผู้ใช้จริง)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { btnDm: string }).btnDm)}`;

/** ขนาดจอเดียวกับ e2e/responsive (ทุกขนาดที่ e2e รัน) */
const SIZES: Record<string, { width: number; height: number }> = {
  "320x568": { width: 320, height: 568 },
  "360x740": { width: 360, height: 740 },
  "375x667": { width: 375, height: 667 },
  "390x844": { width: 390, height: 844 },
  "412x915": { width: 412, height: 915 },
  "430x932": { width: 430, height: 932 },
  "844x390": { width: 844, height: 390 },
  "fold-280x653": { width: 280, height: 653 },
  "fold-717x512": { width: 717, height: 512 },
  "768x1024": { width: 768, height: 1024 },
  "820x1180": { width: 820, height: 1180 },
  "1024x768": { width: 1024, height: 768 },
  "1280x800": { width: 1280, height: 800 },
  "1440x900": { width: 1440, height: 900 },
  "1920x1080": { width: 1920, height: 1080 },
};
/** คีย์บอร์ดมือถือเปิด: interactive-widget=resizes-content → ความสูงเหลือราว 55% (มือถือแนวตั้งเท่านั้น) */
const KEYBOARD = Object.entries(SIZES)
  .filter(([, v]) => v.width < 768 && v.height > v.width)
  .map(([k, v]) => [`${k}+kbd`, { width: v.width, height: Math.round(v.height * 0.55) }] as const);

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (กล้อง/ไมค์จำลอง) + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "ka" | "kb", path: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: SIZES["390x844"], storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const inRoom = async (p: Page) => {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
};

/** ปุ่มถูกตัด/นอกจอ/ถูกทับ → คืนเหตุผล (ว่าง = ผ่าน) */
function clipped(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return [`${sel}: ไม่พบปุ่ม`];
    const r = el.getBoundingClientRect();
    const box = (b: DOMRect | { left: number; top: number; right: number; bottom: number }) => `${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`;
    const out: string[] = [];
    const E = 0.5;
    if (r.width < 1 || r.height < 1) return [`${sel}: ขนาด 0 (${Math.round(r.width)}×${Math.round(r.height)})`];
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    if (r.left < -E || r.top < -E || r.right > vw + E || r.bottom > vh + E) out.push(`${sel}: นอกจอ ปุ่ม ${box(r)} จอ ${vw}×${vh}`);
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === "visible" && s.overflowY === "visible" && s.clipPath === "none") continue;
      const b = p.getBoundingClientRect();
      const cutX = s.overflowX !== "visible" && (r.left < b.left - E || r.right > b.right + E);
      const cutY = s.overflowY !== "visible" && (r.top < b.top - E || r.bottom > b.bottom + E);
      if (cutX || cutY) out.push(`${sel}: ถูกตัดโดย ${p.tagName.toLowerCase()}.${String(p.className).trim().split(/\s+/).join(".")} ปุ่ม ${box(r)} กล่อง ${box(b)}`);
    }
    // กดได้จริง: จุดกลางปุ่มต้องเป็นปุ่มเอง (หรือลูกของปุ่ม) ไม่ใช่อะไรทับ
    const hit = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), vw - 1), Math.min(Math.max(r.top + r.height / 2, 0), vh - 1));
    if (!out.length && hit && hit !== el && !el.contains(hit)) out.push(`${sel}: ถูกทับโดย ${hit.tagName.toLowerCase()}.${String(hit.className).trim().split(/\s+/).join(".")}`);
    return out;
  }, selector);
}

/** ไล่ทุกขนาดจอ ตรวจทุกปุ่ม · รวมผลแล้วค่อย expect (เห็นทุกจุดที่พังในรอบเดียว) */
async function sweep(page: Page, selectors: string[], sizes: (readonly [string, { width: number; height: number }])[] = Object.entries(SIZES)) {
  const bad: string[] = [];
  for (const [label, v] of sizes) {
    await page.setViewportSize(v);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    for (const sel of selectors) for (const why of await clipped(page, sel)) bad.push(`[${label}] ${why}`);
  }
  return bad;
}

test("จอสายเข้าเต็มจอ (อยู่หน้าอื่น): รับสาย/ปฏิเสธ ไม่ถูกตัดทุกขนาดจอ · ฝั่งโทร: วางสาย", async () => {
  const callee = await open("kb", "/chat/home");
  await callee.page.waitForTimeout(1500); // realtime ต่อแล้ว
  const caller = await open("ka", `/chat${dmPath()}`);
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".ring-screen")).toBeVisible({ timeout: 10_000 });
  expect(await sweep(callee.page, [".ring-screen .call-btn.ok", ".ring-screen .call-btn.end"])).toEqual([]);
  expect(await sweep(caller.page, [".call-overlay .call-btn.end"])).toEqual([]);
  // รับสาย → ในสาย: วางสาย · ปิดไมค์ · กล้อง ทั้งสองฝั่ง
  await callee.page.setViewportSize(SIZES["390x844"]);
  await callee.page.locator(".ring-screen .call-btn.ok").click();
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });
  const inCall = [".call-overlay .call-btn.end", '.call-overlay [data-testid="call-mute"]', '.call-overlay [data-testid="call-cam"]'];
  expect(await sweep(caller.page, inCall)).toEqual([]);
  expect(await sweep(callee.page, inCall)).toEqual([]);
  await caller.page.setViewportSize(SIZES["390x844"]);
  await caller.page.locator(".call-overlay .call-btn.end").click();
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("สายเข้าตอนอยู่ในห้อง: รับสาย/ปฏิเสธ ไม่ถูกตัดทุกขนาดจอ", async () => {
  const callee = await open("kb", `/chat${dmPath()}`);
  await inRoom(callee.page);
  const caller = await open("ka", `/chat${dmPath()}`);
  await inRoom(caller.page);
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".call-overlay .call-btn.ok")).toBeVisible({ timeout: 10_000 });
  expect(await sweep(callee.page, [".call-overlay .call-btn.ok", ".call-overlay .call-btn.end"])).toEqual([]);
  await callee.page.setViewportSize(SIZES["390x844"]);
  await callee.page.locator(".call-overlay .call-btn.end").click();
  await expect(caller.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ปุ่มส่งข้อความ: ทุกขนาดจอ + คีย์บอร์ดเปิด (มือถือแนวตั้ง)", async () => {
  const { ctx, page } = await open("ka", `/chat${dmPath()}`);
  await inRoom(page);
  const ta = page.locator(".composer textarea");
  await ta.fill("ทดสอบปุ่มส่งไม่ถูกตัด ".repeat(6)); // ข้อความยาว (ช่องพิมพ์ขยายหลายบรรทัด)
  await expect(page.getByTestId("send-btn")).toBeVisible();
  expect(await sweep(page, ['[data-testid="send-btn"]'])).toEqual([]);
  await ta.focus();
  expect(await sweep(page, ['[data-testid="send-btn"]'], KEYBOARD)).toEqual([]);
  await ta.fill(""); // ไม่ส่งจริง
  await ctx.close();
});
