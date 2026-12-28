/**
 * #android-share-fallback (ภาพหน้าจอ): Android Chrome ไม่มี getDisplayMedia → ถ่ายภาพหน้าจอ → เมนูแชร์ → Arena
 * จำลองด้วย form POST multipart ไป /chat/share-in (แบบที่ share_target ของ PWA ส่ง) · service worker เก็บภาพในเครื่อง → /share?inbox=
 * → หน้าแชร์เลือกห้องที่กำลังโทรให้เอง → ส่ง → ฝั่งรับเห็นภาพเต็มพื้นที่วิดีโอในสาย + ป้าย "จอของ X · N วินาทีที่แล้ว"
 * วัดเวลา กดส่ง → อีกฝ่ายเห็น (log ตัวเลขล้วน)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { openMore } from "./call-more";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/share-screenshot";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { shotDm: string };
const roomPath = (r: string) => `/c/${encodeURIComponent(r)}`;

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + service worker — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--ignore-certificate-errors"] }); // service worker ไม่สน ignoreHTTPSErrors (ใบรับรอง dev)
});
test.afterAll(async () => browser?.close());

/** มือถือ Android: ไม่มี getDisplayMedia · แชร์ไฟล์ได้ (navigator.canShare) */
async function open(who: "ha" | "hb", path: string, sw: boolean) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: sw ? "allow" : "block",
    viewport: { width: 384, height: 830 },
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
  });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    Reflect.deleteProperty(MediaDevices.prototype, "getDisplayMedia");
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (d?: { files?: File[] }) => !!d?.files?.length });
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
const inRoom = async (p: Page) => {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
};

/** แบบที่ Android ส่งเข้า share_target: POST multipart (media = ภาพหน้าจอ 720×1600) */
async function shareScreenshot(p: Page) {
  await p.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 1600;
    const g = c.getContext("2d")!;
    g.fillStyle = "#1e3a8a";
    g.fillRect(0, 0, 720, 1600);
    g.fillStyle = "#fff";
    g.font = "bold 64px sans-serif";
    g.fillText("Settings", 60, 160);
    for (let i = 0; i < 8; i++) g.fillRect(60, 260 + i * 150, 600, 90);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
    const f = document.createElement("form");
    f.method = "POST";
    f.action = "/chat/share-in";
    f.enctype = "multipart/form-data";
    const input = document.createElement("input");
    input.type = "file";
    input.name = "media";
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "Screenshot_20261212.png", { type: "image/png" }));
    input.files = dt.files;
    f.appendChild(input);
    document.body.appendChild(f);
    f.submit();
  });
}

test("share_target รับภาพ (POST multipart) · ไม่มี service worker = ไปหน้าแชร์พร้อมบอกว่าภาพไม่มา", async ({ request }) => {
  const m = await (await request.get(`${BASE}/chat/manifest.webmanifest`)).json();
  expect(m.share_target).toEqual({
    action: "/chat/share-in",
    method: "POST",
    enctype: "multipart/form-data",
    params: { title: "title", text: "text", url: "url", files: [{ name: "media", accept: ["image/*"] }] },
  });
  const res = await request.post(`${BASE}/chat/share-in`, {
    multipart: { text: "hi", media: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("89504e47", "hex") } },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(303);
  const loc = new URL(res.headers().location, BASE);
  expect(loc.pathname).toBe("/chat/share");
  expect([loc.searchParams.get("text"), loc.searchParams.get("shareErr")]).toEqual(["hi", "1"]);
});

test("ระหว่างโทร: ภาพหน้าจอ → แชร์เข้า Arena → ห้องที่โทรถูกเลือกให้ → อีกฝ่ายเห็นเต็มพื้นที่วิดีโอ", async () => {
  const room = data().shotDm;
  // ฝั่งดูเปิดห้องไว้ (รอ WebSocket ต่อจริง ไม่ใช้เวลาตายตัว) → สายเข้าขึ้นในห้อง
  const viewer = await open("ha", roomPath(room), false);
  await inRoom(viewer.page);
  const phone = await open("hb", roomPath(room), true);
  await inRoom(phone.page);
  await phone.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  const accept = viewer.page.locator(".call-overlay .call-btn.ok");
  await expect(accept).toBeVisible({ timeout: 10_000 });
  await accept.click();
  await expect(phone.page.locator(".call-overlay .call-status")).not.toContainText("กำลังโทร", { timeout: 15_000 });

  // ปุ่มแชร์จอบนมือถือที่แชร์สดไม่ได้ = บอกวิธีภาพหน้าจอ → แชร์เข้า Arena (+ ชวนติดตั้งแอป เพราะยังเปิดในแท็บ)
  await openMore(phone.page);
  await phone.page.getByTestId("call-share").click();
  await expect(phone.page.locator(".call-overlay")).toContainText("ภาพหน้าจอ");
  await expect(phone.page.locator(".call-overlay")).toContainText("ติดตั้งแอปจาก Chrome");
  await phone.page.screenshot({ path: `${SHOTS}/hint-384.png` });

  // เมนูแชร์ของ Android เปิด Arena เป็นอีกหน้าต่าง (สายเดิมยังอยู่)
  const share = await phone.ctx.newPage();
  await share.goto(`${BASE}/chat/settings`);
  // แอปที่ติดตั้งแล้วมี service worker คุมอยู่ก่อนเสมอ (ติดตั้งครั้งแรก = โหลดใหม่ 1 ครั้งให้ SW คุม)
  await share.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15_000 });
  await share.reload();
  await expect.poll(() => share.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  await shareScreenshot(share);
  await share.waitForURL(/\/chat\/share\?inbox=[a-z0-9]+/);
  await expect(share.getByTestId("share-shots").locator("img")).toHaveCount(1);
  await expect(share.locator(`.share-row[data-room="${room}"] input`)).toBeChecked(); // ห้องที่โทรอยู่ = เลือกให้แล้ว
  await expect(share.getByTestId("share-to-call")).toBeVisible();
  expect(await share.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await share.screenshot({ path: `${SHOTS}/share-page-384.png` });

  const t0 = Date.now();
  await share.getByTestId("share-send").click();
  const shot = viewer.page.getByTestId("call-shot");
  await expect(shot.locator("img")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => shot.locator("img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  console.log(`[share-screenshot] send→visible ${Date.now() - t0} ms`);
  await expect(viewer.page.getByTestId("call-shot-label")).toContainText("จอของ");
  await expect(share.getByTestId("share-sent-back")).toBeVisible(); // ไม่เปิดห้องซ้อนในหน้าต่างแชร์
  await expect(phone.page.locator(".call-overlay")).toBeVisible(); // สายเดิมยังอยู่
  // ภาพอยู่ในแชทด้วย (หลังวางสายยังดูได้) · inbox ในเครื่องถูกล้าง
  expect(await share.evaluate(async () => (await (await caches.open("arena-share-inbox")).keys()).length)).toBe(0);
  await viewer.page.screenshot({ path: `${SHOTS}/viewer-in-call-384.png` });

  await viewer.page.getByRole("button", { name: "ปิดภาพ" }).click();
  await expect(shot).toHaveCount(0);
  await phone.page.locator(".call-btn.end").click();
  await expect(viewer.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await viewer.ctx.close();
  await phone.ctx.close();
});
