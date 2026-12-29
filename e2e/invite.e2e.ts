/**
 * #arena-invite-autofriend (Kelvin 8 ธ.ค. 21:23): "ลิงก์เชิญเพื่อนในแชท เมื่อเพื่อนกดตอบรับ เข้าหน้า login แล้วเป็นเพื่อนกันได้เลย"
 * #invite-to-chat (Kelvin 9 ธ.ค. "เพิ่มเพื่อนแล้วไปหน้าแชทเลย"): ไม่มีหน้ายืนยัน/ไม่ต้องกด
 * - คนใหม่: เปิดลิงก์ → login เอง (อีเมลลิงก์ในเทส · Google/SSO ใช้ next เดียวกัน) → สมัคร → เป็นเพื่อน + ห้องแชทกับคนเชิญ
 * - คนมีบัญชี: เปิดลิงก์ → เป็นเพื่อน + ห้องแชททันที · เป็นเพื่อนแล้ว = ห้องแชทเดิม
 * - ลิงก์ของตัวเอง = แชร์ลิงก์ + ไปหน้าแชท · ลิงก์ใช้ไม่ได้ = ข้อความ + ไปหน้าแชท · โหมด Super Apps ก็ได้
 */
import { expect, test, type Browser } from "@playwright/test";
import { UA } from "./fixtures/ua";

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

// #invite-to-superapp (Kelvin 16:30 12 ธ.ค. "เวลากดลิงก์เพิ่มเพื่อนให้เรียก chrome ในการเปิด")
// เบราว์เซอร์ในแอป: ไม่พาไปล็อกอินเอง (Google ใช้ไม่ได้ในนั้น) · การ์ดเปิดนอกแอป · iPhone = Safari + Chrome + ภาพสอน · Android = Chrome (intent)
async function inApp(browser: Browser, ua: string, token: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, userAgent: ua });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    (window as unknown as { __arenaExtNav: (u: string) => void; __navTo: string[] }).__navTo = [];
    (window as unknown as { __arenaExtNav: (u: string) => void }).__arenaExtNav = (u) => void (window as unknown as { __navTo: string[] }).__navTo.push(u);
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/chat/f/${token}`);
  return { ctx, page };
}

test("ลิงก์เชิญในเบราว์เซอร์ของ LINE/Messenger iPhone → การ์ดเปิดใน Safari/Chrome + ภาพสอน · ไม่พาไปล็อกอินเอง · ไม่มีแถบซ้ำ", async ({ browser, browserName }) => {
  const token = await ownerToken(browser);
  for (const [name, ua] of [["line-ios", UA.lineIOS], ["messenger-ios", UA.messengerIOS]] as const) {
    const { ctx, page } = await inApp(browser, ua, token);
    const card = page.getByTestId("invite-open-outside");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("invite-open-safari")).toHaveAttribute("href", `x-safari-${BASE}/chat/f/${token}`);
    await expect(page.getByTestId("invite-open-chrome")).toHaveAttribute("href", `googlechromes://localhost:8790/chat/f/${token}`);
    await expect(page.getByTestId("invite-guide")).toBeVisible();
    await expect(page.getByTestId("invite-accept")).toBeVisible(); // ทางสำรอง (ลิงก์อีเมล)
    expect(new URL(page.url()).pathname).toBe(`/chat/f/${token}`); // อยู่หน้าลิงก์เชิญ ไม่ถูกพาไปล็อกอิน
    for (const id of ["invite-open-safari", "invite-open-chrome"]) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await page.waitForTimeout(1700); // แถบของทั้งเว็บขึ้นที่ ~1.5 วิ (InAppBanner) — หน้านี้ต้องไม่ขึ้นซ้ำ
    await expect(page.locator('[data-testid="inapp-banner"], [data-testid="inapp-float"]')).toHaveCount(0);
    await page_ok(page);
    if (browserName === "chromium") await page.screenshot({ path: `docs/review/invite-superapp/${name}-390.png` });
    await ctx.close();
  }
});

test("ลิงก์เชิญในเบราว์เซอร์ของ Messenger/TikTok Android → ปุ่มเปิดใน Chrome (intent + fallback)", async ({ browser, browserName }) => {
  const token = await ownerToken(browser);
  for (const [name, ua] of [["messenger-android", UA.messengerAndroid], ["tiktok-android", UA.tiktokAndroid]] as const) {
    const { ctx, page } = await inApp(browser, ua, token);
    const href = `${BASE}/chat/f/${token}`;
    await expect(page.getByTestId("invite-open-chrome")).toHaveAttribute("href", `intent://localhost:8790/chat/f/${token}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`);
    await expect(page.getByTestId("invite-open-safari")).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/chat/f/${token}`);
    if (browserName === "chromium") await page.screenshot({ path: `docs/review/invite-superapp/${name}-390.png` });
    await ctx.close();
  }
});

test("ตัวอย่างลิงก์ตอนแชร์ (OG) = Arena + ชื่อคนชวน · บอตพรีวิวไม่ถูกพาออก", async ({ browser }) => {
  const token = await ownerToken(browser);
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, userAgent: UA.fbBot });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const html = await (await ctx.request.get(`${BASE}/chat/f/${token}`, { headers: { "user-agent": UA.fbBot } })).text();
  const meta = (p: string) => new RegExp(`<meta property="${p}" content="([^"]*)"`).exec(html)?.[1];
  expect(meta("og:site_name")).toBe("AaiixZ Chat");
  expect(meta("og:title")).toMatch(/AaiixZ Chat$/);
  expect(meta("og:title")).not.toBe("AaiixZ Chat"); // มีชื่อคนชวน
  expect(meta("og:url")).toMatch(new RegExp(`/chat/f/${token}$`));
  expect(meta("og:image")).toMatch(/^https?:\/\/.+\/chat\/icons\/og\.png/) // e2e SITE_URL = http://localhost · prod = FRIEND_LINK_ORIGIN (https);
  await ctx.close();
});
