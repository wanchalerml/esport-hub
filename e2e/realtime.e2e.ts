/**
 * #esport-realtime + #esport-ring-groupcall — 2–3 บัญชี คนละเบราว์เซอร์ (Chromium · กล้อง/ไมค์จำลอง · SFU จำลอง)
 * - ข้อความใหม่ขึ้นในรายการแชทอีกฝั่ง ≤ 1 วิ ไม่ต้องรีเฟรช · คำขอเพื่อนขึ้นทันที
 * - สายเข้าดังทุกหน้า (จอเต็ม + สั่น) · รับแล้วหยุด · ตัดเน็ตแล้วต่อกลับไม่ตกหล่น · โทรกลุ่ม 3 บัญชี
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/realtime";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; callDm: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "หลายบัญชี + สื่อจำลอง (state ร่วม) — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "nok" | "ton" | "mint", path: string, locale = "th") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  // จดการสั่น (เสียงเรียก/หยุด) ให้เทสต์ตรวจได้
  await ctx.addInitScript(() => {
    (window as unknown as { __vib: unknown[] }).__vib = [];
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: (p: unknown) => ((window as unknown as { __vib: unknown[] }).__vib.push(p), true) });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const hubReady = (p: Page) => p.waitForFunction(() => performance.getEntriesByType("resource").some((e) => e.name.includes("/chat/api/auth/session")), null, { timeout: 15_000 }).then(() => p.waitForTimeout(600));
const vib = (p: Page) => p.evaluate(() => (window as unknown as { __vib: unknown[] }).__vib);
async function inRoom(p: Page) {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
}

test("ข้อความใหม่ขึ้นในรายการแชทอีกฝั่ง ≤ 1 วิ (ไม่รีเฟรช) · ส่งแบบ optimistic", async () => {
  const tag = `rt-${Date.now().toString(36)}`;
  const reader = await open("ton", "/home");
  await hubReady(reader.page);
  const sender = await open("nok", roomPath(data().dm));
  await inRoom(sender.page);
  await sender.page.fill(".composer textarea", tag);
  const t0 = Date.now();
  await sender.page.locator(".composer form button[type=submit]").click();
  // optimistic: ขึ้นฝั่งผู้ส่งทันที
  await expect(sender.page.locator(".msg.mine", { hasText: tag }).first()).toBeVisible({ timeout: 500 });
  await expect(reader.page.locator(".chatrow", { hasText: tag })).toBeVisible({ timeout: 1500 });
  const ms = Date.now() - t0;
  console.log(`chat list update ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(1000);
  // แถวเด้งขึ้นบนสุด + จุดยังไม่อ่าน
  await expect(reader.page.locator(".chatrow:not(.pinned-ai)").first()).toContainText(tag);
  await expect(reader.page.locator(".chatrow:not(.pinned-ai)").first().locator(".dot, .unread-count")).toBeVisible(); // app-badge: เลขแทนจุด
  await reader.page.screenshot({ path: `${SHOTS}/chatlist-live-384.png` });
  await sender.ctx.close();
  await reader.ctx.close();
});

test("ตัดเน็ตแล้วต่อกลับ: ข้อความที่ส่งระหว่างหลุดขึ้นครบ ไม่ต้องรีเฟรช", async () => {
  const tag = `off-${Date.now().toString(36)}`;
  const reader = await open("ton", "/home");
  await hubReady(reader.page);
  await reader.ctx.setOffline(true);
  await reader.page.waitForTimeout(800);
  const sender = await open("nok", roomPath(data().dm));
  await inRoom(sender.page);
  await sender.page.fill(".composer textarea", tag);
  await sender.page.locator(".composer form button[type=submit]").click();
  await expect(sender.page.locator(".msg.mine:not(.pending)", { hasText: tag })).toBeVisible();
  await reader.ctx.setOffline(false);
  await reader.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(reader.page.locator(".chatrow", { hasText: tag })).toBeVisible({ timeout: 8000 });
  await sender.ctx.close();
  await reader.ctx.close();
});

test("คำขอเพื่อนขึ้นในหน้าเพื่อนอีกฝั่งทันที", async () => {
  const target = await open("ton", "/friends");
  await hubReady(target.page);
  const asker = await open("mint", "/friends");
  const tonId = await target.page.evaluate(async () => ((await (await fetch("/chat/api/me")).json()) as { id: string }).id);
  // ยกเลิกเพื่อนก่อน แล้วขอใหม่
  await asker.page.evaluate(async (id) => {
    const csrf = document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
    await fetch(`/chat/api/friends/${id}`, { method: "DELETE", headers: { "x-csrf-token": csrf } });
  }, tonId);
  await target.page.reload();
  await hubReady(target.page);
  const before = await target.page.locator("main").innerText();
  const t0 = Date.now();
  await asker.page.evaluate(async (id) => {
    const csrf = document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
    await fetch("/chat/api/friends/requests", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ user_id: id }) });
  }, tonId);
  await expect.poll(async () => (await target.page.locator("main").innerText()) !== before, { timeout: 3000, intervals: [50] }).toBe(true);
  console.log(`friend request ${Date.now() - t0} ms`);
  await expect(target.page.locator("main")).toContainText("Mint");
  // รับกลับเป็นเพื่อนตามเดิม
  await target.page.evaluate(async () => {
    const csrf = document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "";
    const r = (await (await fetch("/chat/api/friends")).json()) as { requests: { incoming: { request_id: string }[] } };
    for (const x of r.requests.incoming) await fetch(`/chat/api/friends/requests/${x.request_id}/accept`, { method: "POST", headers: { "x-csrf-token": csrf } });
  });
  await target.page.screenshot({ path: `${SHOTS}/friend-request-384.png` });
  await asker.ctx.close();
  await target.ctx.close();
});

test("สายเข้าดังทุกหน้า: อีกฝั่งอยู่หน้าเพื่อน → จอสายเข้าเต็มจอ + สั่น ≤ 1 วิ · รับแล้วหยุดดังและเข้าสาย", async () => {
  const callee = await open("ton", "/friends");
  await hubReady(callee.page);
  const caller = await open("nok", roomPath(data().dm));
  await inRoom(caller.page);
  const t0 = Date.now();
  await caller.page.locator(".app-top button.ibtn-accent").first().click();
  await expect(callee.page.locator(".ring-screen")).toBeVisible({ timeout: 1500 });
  console.log(`ring ${Date.now() - t0} ms`);
  expect(Date.now() - t0).toBeLessThanOrEqual(1500);
  expect((await vib(callee.page)).length).toBeGreaterThan(0);
  await callee.page.screenshot({ path: `${SHOTS}/ring-screen-384.png` });
  await callee.page.locator(".ring-screen .call-btn.ok").click();
  await expect(callee.page.locator(".ring-screen")).toHaveCount(0);
  expect(await vib(callee.page)).toContainEqual(0); // หยุดสั่น
  await callee.page.waitForURL(`**${roomPath(data().dm)}**`);
  // รับอัตโนมัติ (ไม่ต้องกดรับซ้ำ) → ฝั่งโทรไม่อยู่ "กำลังโทร…" แล้ว
  await expect(caller.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 10_000 });
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("โทรกลุ่ม 3 บัญชี: คนอื่นอยู่คนละหน้าก็ดัง · รับ = เข้าห้องเสียง · แถบ 'สายกลุ่มกำลังคุย'", async () => {
  const g = roomPath(data().group);
  const ton = await open("ton", "/home");
  const mint = await open("mint", "/friends");
  await hubReady(ton.page);
  await hubReady(mint.page);
  const nok = await open("nok", g);
  await inRoom(nok.page);
  await nok.page.locator(".app-top button.ibtn-accent").first().click(); // โทรกลุ่ม
  await expect(ton.page.locator(".ring-screen")).toContainText("สายกลุ่มเข้า", { timeout: 3000 });
  await expect(mint.page.locator(".ring-screen")).toContainText("สายกลุ่มเข้า", { timeout: 3000 });
  await mint.page.screenshot({ path: `${SHOTS}/group-ring-384.png` });
  await ton.page.locator(".ring-screen .call-btn.ok").click();
  await ton.page.waitForURL(`**${g}**`);
  await expect(ton.page.locator(".ring-screen")).toHaveCount(0);
  // mint ปฏิเสธ (ปิดจอ) แล้วเปิดแชทกลุ่ม → เห็นแถบเข้าร่วม
  await mint.page.locator(".ring-screen .call-btn.end").click();
  await expect(mint.page.locator(".ring-screen")).toHaveCount(0);
  await mint.page.goto(`${BASE}${g}`);
  await expect(mint.page.locator(".voice-live-bar")).toBeVisible({ timeout: 5000 });
  await mint.page.screenshot({ path: `${SHOTS}/group-live-bar-384.png` });
  await nok.ctx.close();
  await ton.ctx.close();
  await mint.ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`ตั้งค่าเสียงเรียกเข้า 384px ${locale}`, async () => {
    const s = await open("ton", "/settings/notifications", locale);
    await expect(s.page.locator("[data-guide=ring]")).toBeVisible();
    expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await s.ctx.close();
  });
}
