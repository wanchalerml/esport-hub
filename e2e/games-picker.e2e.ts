/** #esport-games-picker: ตัวเลือกเกมใน /settings — มือถือ = แผ่นล่าง · คอม = dialog · ค้นชื่อย่อ · ชิป ✕ · 5 ภาษา */
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
test.describe.configure({ mode: "serial" }); // ผู้ใช้เดียวกันในเบราว์เซอร์เดียว (เกมโปรด) → ทีละข้อ
// #e2e-flaky-fix: บัญชีแยกต่อเบราว์เซอร์ (gp-<browser>) — เดิมใช้ nok ร่วมกัน 3 เบราว์เซอร์พร้อมกัน → อีกเบราว์เซอร์ล้าง/เพิ่มชิประหว่าง Chromium โหลดหน้าใหม่

for (const [size, viewport] of [["375", { width: 375, height: 812 }], ["1366", { width: 1366, height: 768 }]] as const) {
  for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
    test(`ตัวเลือกเกม ${size} ${locale}`, async ({ browser, browserName }) => {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport, storageState: `${STATE}/gp-${browserName}.json` });
      await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
      const page = await ctx.newPage();
      // #games-picker-race: PUT บันทึกเกมต้องไม่ซ้อนกัน (ซ้อน = ถึง server สลับลำดับ ค่าเก่าทับค่าใหม่)
      let inflight = 0;
      let maxInflight = 0;
      const isSave = (r: { method(): string; url(): string }) => r.method() === "PUT" && /\/api\/me\/(favorites|playing)/.test(r.url());
      page.on("request", (r) => isSave(r) && (maxInflight = Math.max(maxInflight, ++inflight)));
      const done = (r: { method(): string; url(): string }) => isSave(r) && inflight--;
      page.on("requestfinished", done);
      page.on("requestfailed", done);
      // จำลอง CI ที่ช้า: หน่วง PUT ตัวคี่ 600ms ก่อนถึง server → ถ้ายิงซ้อนกัน ตัวเก่าจะถึงทีหลังและทับค่าใหม่ (บั๊กเดิม) ทุกครั้ง
      let puts = 0;
      await page.route("**/api/me/favorites", async (route) => {
        if (route.request().method() === "PUT" && ++puts % 2 === 1) await new Promise((r) => setTimeout(r, 600));
        await route.continue();
      });
      await page.goto("/settings/games");
      const fav = page.locator(".gp").nth(1);
      // ล้างของเดิม
      while (await fav.locator(".gp-chip button").count()) await fav.locator(".gp-chip button").first().click();
      await fav.locator("button[aria-haspopup=dialog]").click();
      const panel = page.locator(".gp-panel");
      await expect(panel).toBeVisible();
      const box = (await panel.boundingBox())!;
      if (viewport.width < 768) expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(viewport.height - 2); // แผ่นล่าง
      else expect(box.y).toBeGreaterThan(20); // dialog กลางจอ
      expect(box.width).toBeLessThanOrEqual(viewport.width);
      // ขั้น 1 เลือกหมวด (ยังไม่กางรายชื่อ) → ขั้น 2 รายชื่อในหมวด
      await expect(panel.locator(".gp-list")).toHaveCount(0);
      const sel = panel.locator(".gp-cat select");
      await sel.selectOption("affiliate");
      await expect(panel.locator(".gp-list .gp-row").first()).toContainText("Lumivara");
      await sel.selectOption("moba");
      await expect(panel.locator(".gp-list .gp-row", { hasText: "Arena of Valor" })).toHaveCount(1);
      expect(await sel.locator("option").count()).toBeGreaterThan(5);
      // #195: บันทึกเรียงคิวทีละคำขอ → ระหว่างคำขอมีช่วง inflight = 0 สั้น ๆ ก่อนตัวถัดไปออก
      // (โพรบ: PUT จบแล้วตัวถัดไปออกใน 0–1ms · สูงสุด 3 ช่วง/รอบ) · reload ตกช่วงนั้น = ตัดคำขอที่มีเกมครบทิ้ง
      // → รอ response ของ PUT ที่มีเกมครบ 2 ตัวจริงก่อน reload (สัญญาณจริง ไม่ใช่รอเวลา)
      const savedBoth = page.waitForResponse((r) => {
        const q = r.request();
        if (q.method() !== "PUT" || !/\/api\/me\/favorites/.test(q.url()) || !r.ok()) return false;
        return (JSON.parse(q.postData() ?? "{}") as { game_ids?: string[] }).game_ids?.length === 2;
      });
      // ค้นชื่อย่อ
      await panel.locator("input[type=search]").fill("ff");
      await panel.locator(".gp-row", { hasText: "Free Fire" }).click();
      await panel.locator("input[type=search]").fill("mlbb");
      await panel.locator(".gp-row", { hasText: "Mobile Legends" }).click();
      await expect(panel.locator(".gp-chip")).toHaveCount(2);
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect(fav.locator(".gp-chip")).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      // บันทึกแล้ว (โหลดใหม่ยังอยู่) — ทุกเบราว์เซอร์ (บัญชีของตัวเอง)
      await savedBoth;
      await expect.poll(() => inflight).toBe(0);
      expect(maxInflight).toBe(1);
      await page.reload();
      await expect(page.locator(".gp").nth(1).locator(".gp-chip")).toHaveCount(2);
      await ctx.close();
    });
  }
}

// #esport-lumivara-logo: /games มีโลโก้ Lumivara (static ของเรา) · ไม่มีรูปโหลดจากโดเมนอื่น · 384px × 5 ภาษา
for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`/games โลโก้ Lumivara 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/nok.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    const foreign: string[] = [];
    page.on("request", (r) => r.resourceType() === "image" && !r.url().startsWith("https://localhost:8790") && !r.url().startsWith("data:") && foreign.push(r.url()));
    await page.goto("/games");
    const logo = page.locator('img[alt="Lumivara Online"]').first();
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((i: HTMLImageElement) => i.naturalWidth > 0 && i.src.includes("/games/lumivara-logo.webp"))).toBe(true);
    await page.goto("/g/lumivara");
    await expect(page.locator('img[alt="Lumivara Online"]').first()).toBeVisible();
    expect(foreign).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await ctx.close();
  });
}
