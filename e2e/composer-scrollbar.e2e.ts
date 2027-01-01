/** #contact-color: ช่องพิมพ์ขึ้นแถบเลื่อนเฉพาะเมื่อข้อความสูงเกิน 160px (แถบเลื่อนแบบกินที่ เหมือน Chrome บน Windows) · ห้องแชท + ห้องผู้ช่วย */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const look = (p: Page) =>
  p.locator(".composer textarea").evaluate((e: HTMLTextAreaElement) => {
    const s = getComputedStyle(e);
    return { bar: e.offsetWidth - e.clientWidth - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth), h: Math.round(e.offsetHeight), hidden: e.scrollHeight - e.clientHeight };
  });

test("ช่องว่าง/สั้น = ไม่มีแถบ · โตตามข้อความ · เกิน 160px = มีแถบ · ลบแล้วแถบหาย · จอแคบลงวัดใหม่", async ({ browserName }) => {
  test.skip(browserName !== "chromium", "แถบเลื่อนแบบกินที่จำลองได้เฉพาะ Chromium");
  const b = await chromium.launch({ args: ["--ignore-certificate-errors"], ignoreDefaultArgs: ["--hide-scrollbars"] });
  const dm = (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm;
  for (const path of [`/c/${encodeURIComponent(dm)}`, "/support"]) {
    const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 1280, height: 800 }, storageState: `${STATE}/nok.json` });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/chat${path}`);
    const box = p.locator(".composer textarea");
    const ack = p.locator('[data-testid="support-notice"] .btn-primary');
    await expect(ack.or(box).first()).toBeVisible();
    if (await ack.isVisible()) await ack.click();
    await box.waitFor();
    await expect.poll(() => look(p), { message: `${path} ว่าง` }).toEqual({ bar: 0, h: 44, hidden: 0 });
    await box.fill("a\nb\nc");
    const three = await look(p);
    expect(three, `${path} 3 บรรทัด`).toMatchObject({ bar: 0, hidden: 0 });
    expect(three.h).toBeGreaterThan(80);
    await box.fill(Array(12).fill("แถว").join("\n"));
    const long = await look(p);
    expect(long.h).toBe(160);
    expect(long.bar, `${path} ยาว`).toBeGreaterThan(5);
    await box.fill("สวัสดี ".repeat(20));
    const wide = await look(p);
    await p.setViewportSize({ width: 360, height: 800 });
    await expect.poll(async () => (await look(p)).h, { message: "จอแคบ = สูงขึ้น" }).toBeGreaterThan(wide.h);
    await expect.poll(async () => { const r = await look(p); return r.h < 160 ? r.hidden : 0; }, { message: "ไม่มีข้อความถูกบัง" }).toBe(0);
    await box.fill("");
    await expect.poll(() => look(p)).toEqual({ bar: 0, h: 44, hidden: 0 });
    // ฟอนต์ไทยบางเครื่อง (Windows) สูงกว่า → บรรทัดเดียวก็เกินช่องเดิม 2px = ต้นเหตุแถบเลื่อนในช่องว่าง
    await p.addStyleTag({ content: ".composer textarea { line-height: 24px !important; }" });
    await box.fill("ก");
    await box.fill("");
    await expect.poll(() => look(p), { message: `${path} ว่าง ฟอนต์สูง` }).toEqual({ bar: 0, h: 46, hidden: 0 });
    await ctx.close();
  }
  await b.close();
});

test("ตัวหนังสือ 130–150% จอแคบ: ปรับความสูงช่องพิมพ์แล้วไม่มี error วนของ ResizeObserver", async ({ browser }) => {
  const dm = (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string }).dm;
  for (const zoom of [130, 150]) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 344, height: 740 }, storageState: `${STATE}/nok.json` });
    const p = await ctx.newPage();
    await p.addInitScript((z) => {
      const w = window as unknown as { errs: string[] };
      w.errs = [];
      addEventListener("error", (e) => w.errs.push(e.message));
      document.addEventListener("DOMContentLoaded", () => document.documentElement.style.setProperty("font-size", `${z}%`));
    }, zoom);
    await p.goto(`${BASE}/chat/c/${encodeURIComponent(dm)}`);
    const box = p.locator(".composer textarea");
    await box.waitFor();
    for (const t of ["ข้อความยาว ".repeat(8), ""]) {
      await box.fill(t);
      await p.setViewportSize({ width: t ? 320 : 412, height: 740 });
      await p.waitForTimeout(300);
    }
    expect(await p.evaluate(() => (window as unknown as { errs: string[] }).errs), `${zoom}%`).toEqual([]);
    await ctx.close();
  }
});
