/**
 * #no-24h-limit (Kelvin 9 ธ.ค. 16:44 "เอาเงื่อนไข 24 hrs ออกทุกฟังก์ชั่น"): บัญชีที่เพิ่งสมัคร (n1 · ไม่ย้อนอายุ)
 * ส่งรูป · ไฟล์ · ข้อความเสียง ใน DM ได้ทันที · ไม่มีแถบ "บัญชีใหม่ (ไม่ถึง 24 ชม.)" · ไม่มี "ส่งเสียงไม่สำเร็จ"
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

test("บัญชีเพิ่งสมัคร: ส่งรูป/ไฟล์/เสียงใน DM ได้ทันที", async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง — Chromium");
  const room = `/chat/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { freshDm: string }).freshDm)}`;
  const br = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const ctx = await br.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: `${STATE}/n1.json`, permissions: ["microphone"], baseURL: "https://localhost:8790" });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  const p = await ctx.newPage();
  await p.goto(`${room}?app=superapp`);
  await p.waitForSelector(".composer textarea");
  // รูป
  const imgs0 = await p.locator(".msg.mine img.att").count();
  const upImg = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
  await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
  expect((await upImg).status()).toBe(201);
  await expect.poll(() => p.locator(".msg.mine img.att").count(), { timeout: 10_000 }).toBe(imgs0 + 1);
  // ไฟล์
  const upFile = p.waitForResponse((r) => r.url().includes("/chat/api/files"));
  await p.locator("[data-testid=file-input]").setInputFiles({ name: "rules.pdf", mimeType: "application/pdf", buffer: PDF });
  expect((await upFile).status()).toBe(201);
  // เสียง: กดค้าง → ส่ง
  const voices = () => p.locator(".msg.mine .voice-bubble").count();
  const v0 = await voices();
  const upVoice = p.waitForResponse((r) => r.url().includes("/chat/api/files") && r.url().includes("voice=1"));
  const box = (await p.locator(".mic-btn").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(1800);
  await p.mouse.up();
  expect((await upVoice).status()).toBe(201);
  await expect.poll(voices, { timeout: 8000 }).toBe(v0 + 1);
  await expect(p.locator("body")).not.toContainText("24 ชม.");
  await expect(p.locator("body")).not.toContainText("ส่งเสียงไม่สำเร็จ");
  await ctx.close();
  await br.close();
});
