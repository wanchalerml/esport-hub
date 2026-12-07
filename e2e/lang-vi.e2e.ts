/** #arena-lang-vi: ภาษาเวียดนาม — ?lang=vi · Accept-Language vi-VN · ตัวเลือกภาษา · ปุ่ม/ป้ายไม่ล้นที่ 360px (ตัวอักษรมีวรรณยุกต์ซ้อน) */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string; server: string };
const VIEW = { width: 360, height: 740 };

/** ปุ่ม/ลิงก์/แท็บที่มีข้อความ: ห้ามล้นกรอบ (ข้อความโดนตัด) · ห้ามออกนอกจอ · ไม่มี scroll แนวนอน */
async function noOverflow(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`hscroll ${document.documentElement.scrollWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>("button, a.btn, a.btn-sm, .tab, .chip, label.check, select")) {
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      if (s.display === "none" || s.visibility === "hidden" || !b.width || el.closest("[hidden], .menu-pop")) continue;
      if (!(el.textContent ?? "").trim()) continue;
      if (b.right > innerWidth + 1 || b.left < -1) out.push(`offscreen ${el.outerHTML.slice(0, 80)}`);
      if (s.overflow !== "visible" && s.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 2) out.push(`clip ${el.outerHTML.slice(0, 80)}`);
    }
    return out;
  });
  expect(bad, label).toEqual([]);
}

test("?lang=vi → หน้าเป็นภาษาเวียดนาม (html lang=vi) และจำไว้", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW });
  const page = await ctx.newPage();
  await page.goto("/login?lang=vi");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("button", { name: /Đăng nhập|Gửi/ }).first()).toBeVisible();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await noOverflow(page, "/");
  await ctx.close();
});

test("เครื่องตั้งภาษาเวียดนาม (vi-VN) → เปิดครั้งแรกเป็นภาษาเวียดนาม", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, locale: "vi-VN" });
  const page = await ctx.newPage();
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await noOverflow(page, "/login");
  await ctx.close();
});

test("ตัวเลือกภาษามี Tiếng Việt", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW });
  const page = await ctx.newPage();
  await page.goto("/login");
  const sel = page.locator("form.lang select").first();
  await expect(sel.locator("option[value=vi]")).toHaveText("Tiếng Việt");
  await sel.selectOption("vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await ctx.close();
});

test("หน้าหลังล็อกอินภาษาเวียดนาม 360px: ปุ่ม/ป้ายไม่ล้น", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ตรวจความกว้างตัวอักษรที่ Chromium (เบราว์เซอร์อื่นตรวจใน responsive)");
  const d = data();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json` });
  await ctx.addCookies([{ name: "lang", value: "vi", url: "https://localhost:8790" }]);
  const page = await ctx.newPage();
  const room = (r: string) => `/c/${encodeURIComponent(r)}`;
  for (const path of ["/home", "/friends", "/friends/add", "/servers", `/s/${d.server}`, "/games", "/settings", "/settings/profile", "/settings/privacy", "/settings/notifications", "/settings/account", "/help", room(d.dm), room(d.group)]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
    await noOverflow(page, path);
    if (path === "/home" || path === "/settings" || path === room(d.dm)) await page.screenshot({ path: `docs/review/lang-vi/${path === "/home" ? "home" : path === "/settings" ? "settings" : "chat"}-360.png` });
  }
  await ctx.close();
});
