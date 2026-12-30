/** #arena-wa-mode: ?app=superapp = หน้าแรกแชทแบบ WhatsApp (DM + กลุ่ม) · ไม่มี ?app = เว็บเดิมทุกอย่าง
 * สี: ทั้งสองโหมดใช้ธีม RRevX เดียวกัน (#arena-theme-rrevx-chat) */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string };
const VIEW = { width: 384, height: 830 };
const bg = () => getComputedStyle(document.body).backgroundColor;

for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`โหมด Super Apps 384px ${locale}`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json`, colorScheme: "light" });
    await ctx.addCookies([{ name: "lang", value: locale, url: "https://localhost:8790" }]);
    const page = await ctx.newPage();
    await page.goto("/home?app=superapp");
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    expect(await page.evaluate(bg)).toBe("rgb(244, 246, 250)"); // ชุดสีเดียวกับแอป (#F4F6FA)
    // DM + กลุ่ม เท่านั้น · มีค้นหา + ปุ่มแชทใหม่ · ไม่มีแท็บเซิร์ฟเวอร์/เกม · ไม่มีลิงก์ Premium
    await expect(page.locator('.chatrow[data-kind="dm"]').first()).toBeVisible();
    await expect(page.locator('.chatrow[data-kind="group"]').first()).toBeVisible();
    await expect(page.locator('.chatrow[data-kind="channel"]').first()).toBeHidden();
    await expect(page.locator("input.search")).toBeVisible();
    await expect(page.locator("a.fab")).toBeVisible();
    await expect(page.locator(".tab-servers")).toBeHidden();
    await expect(page.locator(".tab-games")).toBeHidden();
    expect(await page.locator('a[href*="premium" i]').count()).toBe(0);
    expect(await page.evaluate(() => { const s = getComputedStyle(document.querySelector("a.fab")!); return `${s.backgroundColor} ${s.backgroundImage}`; })).toMatch(/linear-gradient.*34, 211, 238/); // ปุ่มสำคัญ = ไล่สีฟ้า→เขียว (แบบ ข)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (locale === "th") await page.screenshot({ path: "docs/review/wa-mode/home-384.png" });
    // ไปหน้าอื่น / รีโหลด = ยังอยู่ในโหมด (จำในแท็บนี้)
    await page.goto(`/c/${encodeURIComponent(data().dm)}`);
    await page.waitForSelector(".composer textarea");
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    if (locale === "th") await page.screenshot({ path: "docs/review/wa-mode/chat-384.png" });
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/wa-mode/);
    await ctx.close();
  });
}

test("ไม่มี ?app=superapp = เว็บเดิม (Discord): ห้องเซิร์ฟเวอร์อยู่ในรายการ · แท็บครบ · ธีมเดียวกัน", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json`, colorScheme: "light" });
  const page = await ctx.newPage();
  await page.goto("/home");
  await expect(page.locator("html")).not.toHaveClass(/wa-mode/);
  await expect(page.locator('.chatrow[data-kind="channel"]').first()).toBeVisible();
  await expect(page.locator(".tab-servers")).toBeVisible();
  await expect(page.locator(".tab-games")).toBeVisible();
  expect(await page.evaluate(bg)).toBe("rgb(244, 246, 250)");
  // แท็บใหม่ (ไม่มี sessionStorage) ไม่ติดโหมดจากแท็บอื่น
  const p2 = await ctx.newPage();
  await p2.goto("/home?app=superapp");
  await expect(p2.locator("html")).toHaveClass(/wa-mode/);
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/wa-mode/);
  // ?app=web = ออกจากโหมด
  await p2.goto("/home?app=web");
  await expect(p2.locator("html")).not.toHaveClass(/wa-mode/);
  await ctx.close();
});

test("ข้อ 2: ติ๊ก ส่งแล้ว → ถึงแล้ว (อีกฝ่ายเปิดแอป) → อ่านแล้ว · เว็บเดิมไม่มีขั้น 'ถึงแล้ว' · สวิตช์อ่านแล้วอยู่ในโหมดนี้เท่านั้น", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ใช้คู่ผู้ใช้เดียวกัน");
  const room = `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { qualityDm: string }).qualityDm)}`;
  const ca = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json` });
  const cb = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qb.json` });
  const a = await ca.newPage();
  const b = await cb.newPage();
  await b.goto("/home");
  await b.waitForTimeout(1500); // hub ต่อแล้ว
  await a.goto(`${room}?app=superapp`);
  await a.waitForSelector(".composer textarea");
  const text = `tick ${Date.now()}`;
  await a.fill(".composer textarea", text);
  await a.locator(".composer form button[type=submit]").click();
  const tick = a.locator(".msg", { hasText: text }).locator("[data-tick]");
  await expect(tick).toHaveAttribute("data-tick", "delivered", { timeout: 10_000 });
  await b.goto(room);
  await b.waitForSelector(".composer textarea");
  await expect(tick).toHaveAttribute("data-tick", "read", { timeout: 10_000 });
  await a.screenshot({ path: "docs/review/wa-mode/ticks-384.png" });
  // สวิตช์ "แสดงว่าอ่านแล้ว": มีในโหมดนี้ · เว็บเดิมไม่มี
  await a.goto("/settings/privacy");
  await expect(a.getByTestId("read-receipts")).toBeVisible();
  const web = await ca.newPage();
  await web.goto("/settings/privacy");
  await web.waitForLoadState("networkidle");
  await expect(web.getByTestId("read-receipts")).toHaveCount(0);
  // เว็บเดิม: ข้อความใหม่ที่ยังไม่อ่าน = ✓ เดียว (ไม่มีขั้นถึงแล้ว)
  await b.goto("/home");
  await web.goto(room);
  await web.waitForSelector(".composer textarea");
  const t2 = `web ${Date.now()}`;
  await web.fill(".composer textarea", t2);
  await web.locator(".composer form button[type=submit]").click();
  await web.waitForTimeout(1500);
  await expect(web.locator(".msg", { hasText: t2 }).locator("[data-tick]")).toHaveAttribute("data-tick", "sent");
  await ca.close();
  await cb.close();
});

test("ข้อ 3: โหมด Super Apps — ข้อความเสียง (กดค้างอัด · เลื่อนซ้ายยกเลิก) + รูปย่อฝั่งเครื่อง ≤ 1 MB เก็บใน DO (ไม่ใช้ R2) + ไฟล์ชนิดต้องห้ามถูกปฏิเสธ", async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง — Chromium");
  const room = `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { qualityDm: string }).qualityDm)}`;
  const br = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const ctx = await br.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/qa.json`, permissions: ["microphone"], baseURL: "https://localhost:8790" });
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
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
  expect(await p.evaluate(() => document.documentElement.classList.contains("wa-mode"))).toBe(true);
  const voices = () => p.locator(".msg.mine .voice-bubble").count();
  const hold = async (pg: Page, ms: number, dx = 0) => {
    const box = (await pg.locator(".mic-btn").boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await pg.mouse.move(x, y);
    await pg.mouse.down();
    await pg.waitForTimeout(ms);
    if (dx) await pg.mouse.move(x + dx, y, { steps: 8 });
    await pg.mouse.up();
  };
  // เสียง: กดค้าง → ส่ง · เลื่อนซ้าย → ยกเลิก
  const v0 = await voices();
  await hold(p, 1800);
  await expect.poll(voices, { timeout: 8000 }).toBe(v0 + 1);
  await hold(p, 1500, -140);
  await p.waitForTimeout(1500);
  expect(await voices()).toBe(v0 + 1);
  // รูปใหญ่ 3000x2000 PNG → ย่อฝั่งเครื่อง ≤ 1280px ≤ 1 MB · เก็บที่สำรอง (DO) ไม่ใช่ R2
  const png = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [3000, 2000];
      const g = c.getContext("2d")!;
      for (let i = 0; i < 400; i++) {
        g.fillStyle = `hsl(${i * 7},80%,50%)`;
        g.fillRect((i * 97) % 3000, (i * 53) % 2000, 300, 200);
      }
      return c.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  const imgs0 = await p.locator(".msg.mine img.att").count();
  const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
  await p.locator('[data-testid=image-input]').setInputFiles({ name: "big.png", mimeType: "image/png", buffer: png });
  await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
  const res = await up;
  expect(res.status()).toBe(201);
  expect(((await res.json()) as { storage: string }).storage).toBe("fallback");
  expect(Number(res.request().headers()["content-length"] ?? (res.request().postDataBuffer()?.length ?? 0))).toBeLessThanOrEqual(1024 * 1024);
  await expect.poll(() => p.locator(".msg.mine img.att").count(), { timeout: 8000 }).toBe(imgs0 + 1);
  // ชนิดต้องห้าม: exe ปลอมเป็น pdf
  await p.locator("[data-testid=file-input]").setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]) });
  await expect(p.locator(".composer p.help")).toContainText("ส่งไม่ได้", { timeout: 8000 });
  await p.screenshot({ path: "docs/review/wa-mode/media-384.png" });
  await br.close();
});

test("แชทใหม่ (Kelvin ค): โหมด Super Apps = QR/ลิงก์เด่นสุด + ค้น @username · เว็บเดิมไม่เปลี่ยน", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: VIEW, storageState: `${STATE}/nok.json` });
  const p = await ctx.newPage();
  await p.goto("/new?app=superapp");
  const box = p.getByTestId("wa-newchat");
  await expect(box).toBeVisible();
  // อยู่บนสุด: แถวแรกของหน้า = สแกน QR
  const first = await p.locator(".chatrow:visible").first().getAttribute("data-testid");
  expect(first).toBe("wa-scan");
  await expect(p.getByTestId("wa-myqr")).toBeVisible();
  await expect(p.locator('.chatrow.wa-hide[href="/chat/friends/add"]')).toBeHidden();
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await p.screenshot({ path: "docs/review/wa-mode/new-384.png" });
  await p.getByTestId("wa-search").click();
  await p.waitForURL(/\/friends\/add\?do=search/);
  await expect(p.locator("input.search")).toBeFocused();
  await p.goto("/new");
  await p.getByTestId("wa-myqr").click();
  await expect(p.locator(".qr, svg, canvas").first()).toBeVisible();
  // เว็บเดิม: แท็บใหม่ไม่มีโหมด → ไม่มีกล่องนี้ · แถวเพิ่มเพื่อนเดิมอยู่
  const p2 = await ctx.newPage();
  await p2.goto("/new?app=web");
  await expect(p2.getByTestId("wa-newchat")).toBeHidden();
  await expect(p2.locator('.chatrow.wa-hide[href="/chat/friends/add"]')).toBeVisible();
  await ctx.close();
});
