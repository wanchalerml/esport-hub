/**
 * #play-account-pages (Kelvin 15 ธ.ค. · Google Play): /account/delete ใช้ได้จริง (ไม่ต้องติดตั้งแอป · ทุกสถานะบัญชี)
 * /privacy /terms ตอบ 200 + ลิงก์หน้าลบบัญชี · #premium-hide-in-app: UA ArenaApp/1 → html[data-arena-app] ซ่อน [data-premium-buy]
 */
import { expect, test } from "@playwright/test";

const BASE = "https://localhost:8790";

test("ยังไม่ล็อกอิน: /account/delete อ่านขั้นตอนได้ + ปุ่มเข้าสู่ระบบกลับมาหน้านี้ · privacy/terms 200 มีลิงก์", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  const r = await page.goto(`${BASE}/chat/account/delete`);
  expect(r!.status()).toBe(200);
  await expect(page.getByTestId("account-delete").locator("ol li")).toHaveCount(3);
  await expect(page.getByTestId("account-delete-login")).toHaveAttribute("href", "/chat/login?next=%2Faccount%2Fdelete");
  await expect(page.getByTestId("account-delete-pending")).toBeVisible();
  await expect(page.getByTestId("delete-account-form")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.screenshot({ path: `docs/review/play-account-pages/delete-anon-th-384-${browserName}.png` });
  for (const p of ["privacy", "terms"]) {
    const rr = await page.goto(`${BASE}/chat/${p}`);
    expect(rr!.status()).toBe(200);
    await expect(page.locator('a[href="/chat/account/delete"]')).toHaveCount(1);
  }
  await ctx.close();
});

test("คนใหม่ (ยังไม่ครบ onboarding) ลบบัญชีที่ /account/delete ได้ → หน้าเสร็จ + ออกจากระบบ", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 800 } });
  await ctx.addCookies([{ name: "lang", value: "en", url: BASE }]);
  const page = await ctx.newPage();
  const who = `e2e_del_${browserName.slice(0, 2)}${Date.now().toString(36).slice(-5)}`;
  await page.goto(`${BASE}/chat/login?next=%2Faccount%2Fdelete`);
  await page.fill("input[type=email]", `${who}@example.com`);
  await page.click("form button.btn-primary");
  await page.goto((await page.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  await page.goto(`${BASE}/chat/account/delete`);
  const form = page.getByTestId("delete-account-form");
  await expect(form).toBeVisible();
  const btn = form.locator("button");
  await expect(btn).toBeDisabled();
  await form.locator("input").fill("DELETE");
  await page.screenshot({ path: `docs/review/play-account-pages/delete-signed-in-en-384-${browserName}.png` });
  await btn.click();
  await page.waitForURL("**/chat/account/delete?done=1");
  await expect(page.getByTestId("account-delete-done")).toBeVisible();
  // ออกจากระบบแล้ว: หน้าเดิมกลับเป็นปุ่มเข้าสู่ระบบ
  await page.goto(`${BASE}/chat/account/delete`);
  await expect(page.getByTestId("account-delete-login")).toBeVisible();
  await ctx.close();
});

test("#premium-hide-in-app: UA ArenaApp/1 ซ่อน [data-premium-buy] · เบราว์เซอร์ปกติไม่ซ่อน", async ({ browser }) => {
  for (const [ua, hidden] of [["Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile ArenaApp/1.0.3", true], ["Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile", false]] as const) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", userAgent: ua });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/chat/account/delete`);
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-arena-app"))).toBe(hidden ? "1" : null);
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.setAttribute("data-premium-buy", "");
      a.id = "pb";
      a.textContent = "x";
      document.body.appendChild(a);
    });
    await (hidden ? expect(page.locator("#pb")).toBeHidden() : expect(page.locator("#pb")).toBeVisible());
    await ctx.close();
  }
});
