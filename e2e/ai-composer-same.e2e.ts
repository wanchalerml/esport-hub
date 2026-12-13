/**
 * #ai-composer-same (Kelvin 22:48 · superapp-70): ห้องผู้ช่วย AI ใช้ช่องพิมพ์ชุดเดียวกับแชทปกติ
 * - แผ่น + ห้อง AI = เอกสาร/ไฟล์ · รูปภาพ · กล้อง · ไฟล์เสียง (ไม่มีตำแหน่ง/สติกเกอร์)
 * - placeholder "พิมพ์คำถาม…" · ปุ่มคุยด้วยเสียงอยู่หัวห้อง · ไม่มีช่องพิมพ์ AI แบบเก่า (ปุ่มแนบ/ปุ่มคุยสดในช่องพิมพ์)
 * - ไมค์แบบแชทปกติ (กดค้าง → ปล่อย) และไฟล์เสียงจากแผ่น + → ถอดเป็นข้อความ → AI ตอบ
 * - ภาพ 360/1280 เทียบกับห้องแชทปกติ (ขนาด/ตำแหน่งปุ่ม + ช่องพิมพ์ ไมค์ เท่ากัน)
 * Chromium + ไมค์/กล้องจำลอง (mock ถอดเสียง/AI)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "test-results/ai-composer-same";
test.describe.configure({ mode: "serial" });

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์/กล้องจำลอง + state ร่วม — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => browser?.close());

const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { aiComposerRoom: string }).aiComposerRoom;

async function open(path: string, w = 360, h = 800) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/ac.json`, permissions: ["microphone", "camera"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  const accept = page.locator('[data-testid="support-notice"] button.btn-primary');
  if (path === "/support" && (await accept.count())) await accept.click();
  await page.waitForSelector(".composer textarea");
  return { ctx, page };
}
const rows = (p: Page) => p.getByTestId("plus-sheet").locator("[role=menuitem]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!));
const userMsgs = (p: Page) => p.locator('.support-msg[data-role="user"]');
const aiMsgs = (p: Page) => p.locator('.support-msg[data-role="ai"]:not(.streaming)');

test("ห้อง AI: แผ่น + = เอกสาร/รูป/กล้อง/ไฟล์เสียง เท่านั้น · placeholder เดิม · ปุ่มคุยอยู่หัวห้อง · ไม่มีช่องพิมพ์เก่า", async () => {
  const { ctx, page } = await open("/support");
  const ta = page.locator(".composer textarea");
  await expect(ta).toHaveAttribute("placeholder", "พิมพ์คำถาม…");
  await expect(page.getByTestId("asst-call")).toBeVisible();
  await expect(page.locator('[data-testid="voice-toggle"], [data-testid="attach-toggle"]')).toHaveCount(0);
  await expect(page.locator(".composer .mic-btn")).toBeVisible(); // ว่าง = ไมค์ (แบบแชทปกติ)
  await ta.fill("ทดสอบ");
  await expect(page.locator(".composer [data-testid=send-btn]")).toBeVisible(); // มีข้อความ = ส่ง
  await expect(page.locator(".composer .mic-btn")).toHaveCount(0);
  await ta.fill("");
  await page.getByTestId("plus-btn").click();
  expect(await rows(page)).toEqual(["plus-file", "plus-library", "plus-camera", "plus-audio", "plus-screenshot"]);
  await expect(page.getByTestId("media-left")).toContainText("รูป");
  // แผ่นไม่ถูกแถบล่างของแอปบัง: ทุกแถวกดได้จริง (จุดกลางแถวคือแถวนั้นเอง)
  for (const id of await rows(page)) {
    const hit = await page.getByTestId(id).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(hit, id).toBe(true);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.screenshot({ path: `${SHOTS}/ai-plus-360.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("plus-sheet")).toHaveCount(0);
  await ctx.close();
});

test("ห้อง AI: ไฟล์เสียงจากแผ่น + → ถอดเป็นข้อความ → AI ตอบ", async () => {
  const { ctx, page } = await open("/support");
  const n = await aiMsgs(page).count();
  const tr = page.waitForResponse((r) => r.url().includes("/chat/api/support/voice/transcribe"));
  await page.getByTestId("pick-audio").setInputFiles("e2e/fixtures/voice/aac.m4a");
  expect((await tr).status()).toBe(200);
  await expect(userMsgs(page).last()).toContainText("สวัสดีครับ");
  await expect(aiMsgs(page)).toHaveCount(n + 1, { timeout: 15_000 });
  await ctx.close();
});

test("ห้อง AI: ไมค์กดค้าง → ปล่อย = ส่งเสียงให้ AI (ถอด → ตอบ) แบบเดียวกับแชทปกติ", async () => {
  const { ctx, page } = await open("/support");
  const n = await aiMsgs(page).count();
  const tr = page.waitForResponse((r) => r.url().includes("/chat/api/support/voice/transcribe"));
  const mic = (await page.locator(".composer .mic-btn").boundingBox())!;
  await page.mouse.move(mic.x + mic.width / 2, mic.y + mic.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  const res = await tr;
  expect(res.status()).toBe(200);
  expect(Number(new URL(res.url()).searchParams.get("dur"))).toBeGreaterThan(800);
  await expect(userMsgs(page).last()).toContainText("สวัสดีครับ");
  await expect(aiMsgs(page)).toHaveCount(n + 1, { timeout: 15_000 });
  await ctx.close();
});

test("ห้อง AI: ส่งรูปจากแผ่น + ยังใช้ได้ (แจ้งก่อนส่งครั้งแรก → แนบ → ส่ง)", async () => {
  const { ctx, page } = await open("/support");
  await page.getByTestId("plus-btn").click();
  const fc = page.waitForEvent("filechooser");
  await page.getByTestId("plus-library").click();
  await (await fc).setFiles({ name: "screen.png", mimeType: "image/png", buffer: readFileSync("public/icons/icon-512.png") });
  const notice = page.getByTestId("media-notice");
  if (await notice.isVisible().catch(() => false)) await notice.locator(".btn-primary").click();
  await expect(page.locator('[data-testid="media-pending"] img')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".composer [data-testid=send-btn]")).toBeVisible(); // มีรูปรอส่ง = ปุ่มส่ง
  const n = await aiMsgs(page).count();
  await page.fill(".composer textarea", "นี่คือรูปอะไร");
  await page.locator(".composer [data-testid=send-btn]").click();
  await expect(aiMsgs(page)).toHaveCount(n + 1, { timeout: 15_000 });
  await expect(page.locator('.support-msg[data-role="user"] [data-testid="att-image"]').last()).toBeVisible();
  await ctx.close();
});

for (const [w, h] of [
  [360, 800],
  [1280, 800],
] as const) {
  test(`${w}px: ช่องพิมพ์ห้อง AI = ห้องแชทปกติ (ปุ่ม + · ช่องพิมพ์ · ไมค์ ขนาดเดียวกัน) + ภาพเทียบ`, async () => {
    const geo = async (p: Page) =>
      p.locator(".composer form").evaluate((f) => {
        const r = (s: string) => {
          const b = f.querySelector(s)!.getBoundingClientRect();
          return { w: Math.round(b.width), h: Math.round(b.height) };
        };
        return { plus: r("[data-testid=plus-btn]"), mic: r(".mic-btn"), ta: r("textarea").h };
      });
    const ai = await open("/support", w, h);
    const g1 = await geo(ai.page);
    await ai.page.screenshot({ path: `${SHOTS}/ai-${w}.png` });
    await ai.ctx.close();
    const chat = await open(`/chat/c/${encodeURIComponent(room())}`, w, h);
    const g2 = await geo(chat.page);
    await chat.page.screenshot({ path: `${SHOTS}/chat-${w}.png` });
    await chat.ctx.close();
    expect(g1.plus).toEqual(g2.plus);
    expect(g1.mic).toEqual(g2.mic);
    expect(g1.ta).toBe(g2.ta);
    expect(g1.plus.h).toBeGreaterThanOrEqual(44);
  });
}
