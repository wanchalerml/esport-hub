/** #esport-files: แนบไฟล์ (ปุ่มคลิปหนีบ + ลากวาง) · การ์ดไฟล์ · ดาวน์โหลด (เตือนก่อนเปิดไฟล์คนอื่น) · ชนิดต้องห้ามถูกปฏิเสธ · 384/1366 × 5 ภาษา */
import { readFileSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const dm = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm)}`;
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const SHOTS = "docs/review/files";

async function open(browser: Browser, who: "nok" | "ton", width: number, locale = "th") {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: width < 600 ? 830 : 860 }, storageState: `${STATE}/${who}.json` });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(dm());
  await page.waitForSelector(".composer textarea");
  await page.locator(".msg").first().waitFor(); // ประวัติแชทโหลดแล้ว
  return { ctx, page };
}

test("ส่ง PDF ด้วยปุ่มคลิปหนีบ → อีกฝ่ายเห็นการ์ด + ดาวน์โหลดได้ (เตือนก่อน) · 384px", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ส่งไฟล์จริง (state ร่วม) — หน้าตาเบราว์เซอร์อื่นตรวจในชุด 5 ภาษา");
  const tag = `report-${Date.now().toString(36)}`;
  const s = await open(browser, "ton", 384);
  await s.page.locator("[data-testid=file-input]").setInputFiles({ name: `${tag}.pdf`, mimeType: "application/pdf", buffer: PDF });
  const card = s.page.locator(".msg.mine .file-card", { hasText: tag }).last();
  await expect(card).toBeVisible();
  await expect(card).toContainText("PDF");
  // ผู้ส่งดาวน์โหลดของตัวเองได้โดยไม่ต้องเตือน
  await s.page.screenshot({ path: `${SHOTS}/send-384.png` });

  const r = await open(browser, "nok", 384);
  const rc = r.page.locator(".msg .file-card", { hasText: tag }).last();
  await expect(rc).toBeVisible();
  let warned = "";
  r.page.once("dialog", (d) => {
    warned = d.message();
    void d.accept();
  });
  const [dl] = await Promise.all([r.page.waitForEvent("download"), rc.locator("a").click()]);
  expect(warned).toContain("Ton");
  expect(dl.suggestedFilename()).toBe(`${tag}.pdf`);
  expect(readFileSync((await dl.path())!).subarray(0, 5).toString()).toBe("%PDF-");
  // ยกเลิกคำเตือน = ไม่ดาวน์โหลด
  r.page.once("dialog", (d) => void d.dismiss());
  let got = false;
  r.page.once("download", () => (got = true));
  await rc.locator("a").click();
  await r.page.waitForTimeout(500);
  expect(got).toBe(false);
  expect(await r.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await r.page.screenshot({ path: `${SHOTS}/receive-384.png` });
  await s.ctx.close();
  await r.ctx.close();
});

test("ชนิดต้องห้าม: exe ปลอมเป็น pdf / .exe / docm ถูกปฏิเสธพร้อมข้อความ · 384px", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม");
  const s = await open(browser, "ton", 384);
  await s.page.locator(".file-card").first().waitFor();
  const before = await s.page.locator(".file-card").count();
  for (const f of [
    { name: "free-skin.pdf", buffer: Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]) },
    { name: "game.exe", buffer: Buffer.from([0x4d, 0x5a, 0x90, 0]) },
    { name: "budget.docm", buffer: Buffer.from("PK\x03\x04macro") },
  ]) {
    await s.page.locator("[data-testid=file-input]").setInputFiles({ ...f, mimeType: "application/octet-stream" });
    await expect(s.page.locator(".upbar")).toHaveCount(0);
    await expect(s.page.locator(".composer-top .help")).toContainText("PDF, TXT, CSV");
  }
  expect(await s.page.locator(".file-card").count()).toBe(before);
  await s.page.screenshot({ path: `${SHOTS}/rejected-384.png` });
  await s.ctx.close();
});

test("ลากไฟล์มาวางบนแชท (คอม 1366) → แสดงกรอบวาง แล้วส่งเป็นการ์ด", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "state ร่วม");
  const tag = `drop-${Date.now().toString(36)}`;
  const s = await open(browser, "ton", 1366);
  const dt = await s.page.evaluateHandle((name) => {
    const d = new DataTransfer();
    d.items.add(new File(["round,score\n1,13\n"], name, { type: "text/csv" }));
    return d;
  }, `${tag}.csv`);
  await s.page.dispatchEvent(".chat", "dragover", { dataTransfer: dt });
  await expect(s.page.locator(".drop-hint")).toBeVisible();
  await s.page.screenshot({ path: `${SHOTS}/drop-1366.png` });
  await s.page.dispatchEvent(".chat", "drop", { dataTransfer: dt });
  await expect(s.page.locator(".msg.mine .file-card", { hasText: tag }).last()).toBeVisible();
  await expect(s.page.locator(".drop-hint")).toHaveCount(0);
  await s.page.screenshot({ path: `${SHOTS}/send-1366.png` });
  await s.ctx.close();
});

for (const width of [384, 1366]) {
  for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
    test(`ปุ่มแนบไฟล์ + การ์ดไม่ล้นจอ ${width}px ${locale}`, async ({ browser, browserName }) => {
      const s = await open(browser, "nok", width, locale);
      // #chat-composer-plus: ปุ่มแนบไฟล์อยู่ในแผ่น + (ปุ่ม + ต้องมีชื่อ/กดได้)
      const clip = s.page.locator("[data-testid=plus-btn]");
      await expect(clip).toBeVisible();
      const label = await clip.getAttribute("aria-label");
      expect(label && label.length > 1).toBe(true);
      const box = await clip.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(40);
      for (const c of await s.page.locator(".file-card").all()) {
        const b = await c.boundingBox();
        if (b) expect(b.x + b.width).toBeLessThanOrEqual(width + 1);
      }
      expect(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (browserName === "chromium") await s.page.screenshot({ path: `${SHOTS}/${locale}-${width}.png` });
      await s.ctx.close();
    });
  }
}
