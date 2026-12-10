/**
 * #arena-no-age-step-ก (Kelvin 8 ธ.ค.): ไม่ถามวันเกิดทุกเส้นทาง — ใต้ปุ่มเข้าสู่ระบบมีบรรทัดยืนยันอายุ 13+
 * (ต่ำกว่า 20 ได้รับความยินยอมผู้ปกครองแล้ว) + ยอมรับข้อกำหนด/นโยบายความเป็นส่วนตัว (ลิงก์เดิม) · ครบ 6 ภาษา · หน้าจากลิงก์เชิญด้วย
 */
import { expect, test } from "@playwright/test";

const BASE = "https://localhost:8790";
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;

for (const lang of LOCALES) {
  test(`/login ${lang}: บรรทัดยืนยันอายุใต้ปุ่ม + ลิงก์ข้อกำหนด/นโยบาย`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium" && lang !== "th", "ภาษาอื่นตรวจใน chromium");
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/chat/login`);
    const line = page.getByTestId("age-line");
    await expect(line).toBeVisible();
    await expect(line).toContainText("13");
    await expect(line).toContainText("20");
    await expect(line.locator('a[href="/chat/terms"]')).toHaveCount(1);
    await expect(line.locator('a[href="/chat/privacy"]')).toHaveCount(1);
    expect(await line.innerText()).not.toMatch(/\{terms\}|\{privacy\}/);
    // อยู่ใต้ปุ่มเข้าสู่ระบบ
    const btn = await page.locator("form button.btn-primary").boundingBox();
    const box = await line.boundingBox();
    expect(box!.y).toBeGreaterThan(btn!.y);
    // ไม่มีช่องถามวันเกิดในหน้า login
    await expect(page.locator("input[type=date]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `docs/review/no-age/login-${lang}-384-${browserName}.png` });
    await ctx.close();
  });
}

test("ลิงก์เชิญ (ยังไม่ล็อกอิน): ไปหน้า login ทันที (#invite-to-chat) · บรรทัดยืนยันอายุใต้ปุ่ม login", async ({ browser, browserName }) => {
  const owner = await browser.newContext({ ignoreHTTPSErrors: true, storageState: ".e2e/state/invowner.json" });
  const token = (await (await owner.request.get(`${BASE}/chat/api/friends`)).json()).link.token as string;
  await owner.close();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat/f/${token}`);
  await page.waitForURL((u) => u.pathname === "/chat/login");
  await expect(page.getByTestId("age-line")).toContainText("13");
  await page.screenshot({ path: `docs/review/no-age/invite-th-384-${browserName}.png` });
  await ctx.close();
});

test("#arena-age-jit-ก: คนใหม่ (ไม่มีวันเกิด) ค้นหาเพื่อนครั้งแรก → แผ่นถามวันเกิดในหน้า → กรอกแล้วค้นต่อได้", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  const who = `e2e_jit_${browserName.slice(0, 2)}${Date.now().toString(36).slice(-5)}`;
  await page.goto(`${BASE}/chat/login`);
  await page.fill("input[type=email]", `${who}@example.com`);
  await page.click("form button.btn-primary");
  await page.goto((await page.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  await page.waitForURL("**/chat/onboarding**");
  await page.fill("input[name=username]", who);
  await page.click("form button.btn-primary");
  await page.waitForURL("**/chat/home");
  await page.goto(`${BASE}/chat/friends/add`);
  // #e2e-flaky-fix: ช่องค้นเป็น controlled input — พิมพ์ก่อน React hydrate = ค่าหาย ไม่ยิงค้นหา → รอให้ React ผูก handler ก่อน
  await page.waitForFunction(() => {
    const el = document.querySelector("input.search");
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  });
  await page.locator("input.search").fill("e2e_to");
  const sheet = page.getByTestId("age-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("input[type=date]")).toBeVisible();
  await page.screenshot({ path: `docs/review/no-age/age-sheet-384-${browserName}.png` });
  // ต่ำกว่า 13 = ไม่รับ
  await sheet.locator("input[type=date]").fill("2020-01-01");
  await sheet.locator("button.btn-primary").click();
  await expect(sheet.locator(".err")).toBeVisible();
  await sheet.locator("input[type=date]").fill("1995-03-04");
  await sheet.locator("button.btn-primary").click();
  await expect(sheet).toHaveCount(0);
  // คำขอเดิมทำซ้ำหลังกรอก → เจอ e2e_ton (ผู้ใหญ่)
  await expect(page.getByText("@e2e_ton").first()).toBeVisible();
  const me = await (await ctx.request.get(`${BASE}/chat/api/me`)).json();
  expect(me.age_group).toBe("adult");
  await ctx.close();
});
