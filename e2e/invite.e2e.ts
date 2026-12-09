/**
 * #arena-invite-autofriend (Kelvin 8 ธ.ค. 21:23): "ลิงก์เชิญเพื่อนในแชท เมื่อเพื่อนกดตอบรับ เข้าหน้า login แล้วเป็นเพื่อนกันได้เลย"
 * #invite-to-chat (Kelvin 9 ธ.ค. "เพิ่มเพื่อนแล้วไปหน้าแชทเลย"): ไม่มีหน้ายืนยัน/ไม่ต้องกด
 * - คนใหม่: เปิดลิงก์ → login เอง (อีเมลลิงก์ในเทส · Google/SSO ใช้ next เดียวกัน) → สมัคร → เป็นเพื่อน + ห้องแชทกับคนเชิญ
 * - คนมีบัญชี: เปิดลิงก์ → เป็นเพื่อน + ห้องแชททันที · เป็นเพื่อนแล้ว = ห้องแชทเดิม
 * - ลิงก์ของตัวเอง = แชร์ลิงก์ + ไปหน้าแชท · ลิงก์ใช้ไม่ได้ = ข้อความ + ไปหน้าแชท · โหมด Super Apps ก็ได้
 */
import { expect, test, type Browser } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";

async function ownerToken(browser: Browser): Promise<string> {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, storageState: `${STATE}/invowner.json` });
  const r = await ctx.request.get(`${BASE}/chat/api/friends`);
  const token = (await r.json()).link.token as string;
  await ctx.close();
  return token;
}
async function friendsOf(browser: Browser, state: string): Promise<string[]> {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, storageState: `${STATE}/${state}.json` });
  const j = await (await ctx.request.get(`${BASE}/chat/api/friends`)).json();
  await ctx.close();
  return (j.friends as { username: string }[]).map((f) => f.username);
}

test("คนใหม่: ลิงก์เชิญ → login เอง → สมัคร → เป็นเพื่อน + เปิดแชทกับคนเชิญ", async ({ browser, browserName }) => {
  const token = await ownerToken(browser);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat/f/${token}`);
  await page.waitForURL((u) => u.pathname === "/chat/login" && u.searchParams.get("next") === `/f/${token}`);
  const who = `e2e_inv_${browserName.slice(0, 2)}${Date.now().toString(36).slice(-5)}`;
  await page.fill("input[type=email]", `${who}@example.com`);
  await page.click("form button.btn-primary");
  await page.goto((await page.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  await page.waitForURL("**/chat/onboarding**");
  // #arena-no-age-step-ก: ไม่ถามวันเกิด · ไม่มีช่องติ๊ก · มีบรรทัดยืนยันอายุ + ลิงก์ข้อกำหนด/นโยบาย
  await expect(page.locator("input[name=birth_date]")).toHaveCount(0);
  await expect(page.locator("input[name=accept_legal]")).toHaveCount(0);
  await expect(page.getByTestId("age-line")).toContainText("13");
  await page.fill("input[name=username]", who);
  const dn = page.locator("input[name=display_name]");
  if (await dn.count()) await dn.fill("Newbie");
  await page.click("form button.btn-primary");
  // กลับมาที่ลิงก์ → ตอบรับให้เอง → ห้องแชทกับคนเชิญ
  await page.waitForURL(/\/chat\/c\/dm%3A/);
  await expect(page.locator(".composer textarea")).toBeVisible();
  await expect(page.locator(".chat .app-top")).toContainText("Owner");
  expect(await friendsOf(browser, "invowner")).toContain(who);
  expect((await ctx.cookies(BASE)).find((c) => c.name === "__Host-eh_invite")).toBeUndefined(); // ใช้แล้วลบ
  await page.screenshot({ path: `docs/review/invite/invite-new-dm-390-${browserName}.png` });
  await ctx.close();
});

test("คนมีบัญชี: เปิดลิงก์ → เป็นเพื่อน + ห้องแชททันที (ไม่ต้องกด) · เปิดซ้ำ = ห้องเดิม", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "บัญชีเดียวกัน — รันครั้งเดียว");
  const token = await ownerToken(browser);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: `${STATE}/invold.json` });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  expect(await friendsOf(browser, "invowner")).not.toContain("e2e_invold");
  await page.goto(`${BASE}/chat/f/${token}`);
  await page.waitForURL(/\/chat\/c\/dm%3A/);
  const dm = page.url();
  await expect(page.locator(".composer textarea")).toBeVisible();
  await expect(page.locator(".chat .app-top")).toContainText("Owner");
  expect(await friendsOf(browser, "invowner")).toContain("e2e_invold");
  await page.screenshot({ path: `docs/review/invite/invite-old-dm-390-${browserName}.png` });
  await page.goto(`${BASE}/chat/f/${token}`); // เป็นเพื่อนแล้ว
  await page.waitForURL(dm);
  await ctx.close();
});

test("ลิงก์ของตัวเอง = แชร์ลิงก์ + ไปหน้าแชท · ลิงก์ใช้ไม่ได้ = ข้อความ + ไปหน้าแชท", async ({ browser, browserName }) => {
  const token = await ownerToken(browser);
  const own = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: `${STATE}/invowner.json` });
  await own.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const p = await own.newPage();
  await p.goto(`${BASE}/chat/f/${token}`);
  await expect(p.getByText("นี่คือลิงก์ของคุณเอง")).toBeVisible();
  await expect(p.getByTestId("invite-share")).toHaveText(/แชร์ลิงก์/);
  await expect(p.getByTestId("invite-accept")).toHaveCount(0);
  await page_ok(p);
  await p.screenshot({ path: `docs/review/invite/invite-self-390-${browserName}.png` });
  await p.getByTestId("invite-go-chats").click();
  await p.waitForURL((u) => u.pathname === "/chat/home");
  await p.goto(`${BASE}/chat/f/${"Z".repeat(22)}`);
  await expect(p.getByTestId("invite-invalid")).toHaveText("ลิงก์นี้ใช้ไม่ได้แล้ว");
  await p.screenshot({ path: `docs/review/invite/invite-invalid-390-${browserName}.png` });
  await p.getByTestId("invite-go-chats").click();
  await p.waitForURL((u) => u.pathname === "/chat/home");
  await own.close();
});

async function page_ok(p: import("@playwright/test").Page) {
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

test("โหมด Super Apps: ลิงก์เชิญยังไม่ล็อกอิน → ไป SSO ของแอปพร้อม next กลับมาที่ลิงก์", async ({ browser }) => {
  const token = await ownerToken(browser);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await ctx.route("https://app.aaiixz.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  const page = await ctx.newPage();
  const start = page.waitForRequest((r) => new URL(r.url()).pathname === "/chat/api/auth/sso/start");
  await page.goto(`${BASE}/chat/f/${token}?app=superapp`);
  const q = await start;
  expect(new URL(q.url()).searchParams.get("next")).toBe(`/f/${token}`);
  expect((await ctx.cookies(BASE)).find((c) => c.name === "__Host-eh_invite")?.value).toBe(token);
  await ctx.close();
});
