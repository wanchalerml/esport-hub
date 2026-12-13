/** #arena-share-target: /share?url=&text= — ต้องล็อกอิน · allowlist rrevx.com/app.aaiixz.com · เลือกห้อง → ส่ง → การ์ดในห้อง */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { qualityDm: string };
const VIEW = { width: 384, height: 830 };
const LINK = "https://rrevx.com/p/e2e-share";

test("ยังไม่ล็อกอิน → /login?next=/share?... (กลับมาหน้าเดิมหลังล็อกอิน)", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW });
  const page = await ctx.newPage();
  // โหมด Super Apps (#66): /chat/login (#68 basePath) ส่งต่อ SSO ของ shell ทันที → จับคำขอ /login แทนการรอหน้าโหลด · shell จำลอง
  await ctx.route("https://app.aaiixz.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>sso</title>" }));
  const loginReq = page.waitForRequest((r) => new URL(r.url()).pathname === "/chat/login");
  await page.goto(`/share?app=superapp&lang=en&url=${encodeURIComponent(LINK)}&text=hi`);
  const next = new URL((await loginReq).url()).searchParams.get("next")!;
  expect(next.startsWith("/share?")).toBe(true);
  const q = new URLSearchParams(next.split("?")[1]);
  expect([q.get("app"), q.get("url"), q.get("text")]).toEqual(["superapp", LINK, "hi"]);
  expect((await ctx.cookies()).find((c) => c.name === "lang")?.value).toBe("en"); // ?lang= → cookie (ทั้งเว็บ)
  await ctx.close();
});

test("?app=superapp&lang=en → โหมด shell + ข้อความภาษาอังกฤษ", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json` });
  const page = await ctx.newPage();
  await page.goto(`/share?app=superapp&lang=en&url=${encodeURIComponent("https://app.aaiixz.com/ride/track?t=abc")}`);
  await expect(page.locator("html")).toHaveClass(/wa-mode/);
  await expect(page.getByTestId("share-card")).toContainText("AaiixZ Super Apps");
  await expect(page.getByTestId("share-send")).toHaveText("Send");
  await ctx.close();
});

test("ลิงก์นอก allowlist = ส่งไม่ได้ · ไม่มีลิงก์ = แจ้ง", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json` });
  const page = await ctx.newPage();
  for (const q of [`url=${encodeURIComponent("https://evil.example/x")}`, `url=${encodeURIComponent("http://rrevx.com/")}`, "text=hello"]) {
    await page.goto(`/share?${q}`);
    await expect(page.getByTestId("share-blocked")).toBeVisible();
    await expect(page.getByTestId("share-send")).toHaveCount(0);
  }
  await ctx.close();
});

test("แชร์ลิงก์ RRevX → เลือกห้อง → ส่ง → เปิดห้อง + การ์ดตัวอย่าง (384px)", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json` });
  const page = await ctx.newPage();
  const room = data().qualityDm;
  await page.goto(`/share?text=${encodeURIComponent(`ดูอันนี้ ${LINK}`)}`); // Android ใส่ลิงก์มาใน text
  await expect(page.getByTestId("share-card")).toContainText("RRevX");
  await expect(page.locator(".share textarea")).toHaveValue("ดูอันนี้");
  await page.getByTestId("share-send").click();
  await expect(page.locator(".share .err")).toBeVisible(); // ยังไม่เลือกห้อง
  await page.locator(`.share-row[data-room="${room}"]`).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: "docs/review/share/share-384.png" });
  await page.getByTestId("share-send").click();
  await page.waitForURL(`**/c/${encodeURIComponent(room)}`);
  const card = page.getByTestId("link-card").last();
  await expect(card).toContainText("rrevx.com/p/e2e-share");
  expect(await card.getAttribute("href")).toBe(`/out?url=${encodeURIComponent(LINK)}`);
  await page.screenshot({ path: "docs/review/share/chat-card-384.png" });
  await ctx.close();
});

test("manifest มี share_target → /chat/share-in (POST · รับลิงก์ + ภาพ · e2e/share-screenshot)", async ({ request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m.share_target.action).toBe("/chat/share-in");
  expect(m.share_target.params).toMatchObject({ title: "title", text: "text", url: "url" });
});
