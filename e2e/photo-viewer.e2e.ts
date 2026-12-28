/**
 * #photo-viewer (Kelvin 27 ธ.ค. 10:16 · issue #192 PR A): แตะรูปในแชท = ดูรูปทับหน้าเดิม ไม่ออกจากห้อง
 * ปิดได้ครบ: ปุ่มปิด · Esc · แตะพื้นว่าง · ปัดลง · ย้อนกลับของเบราว์เซอร์ · window.__arenaBack (แอป Android)
 * ห้องไม่โหลดใหม่ · ตำแหน่งเลื่อนเดิม · ไม่ทิ้ง history ค้าง · โฟกัสกลับที่รูปเดิม
 * เปิดห้องที่มีรูปโหลดช้า (1.2 วิ) → ยังอยู่ล่างสุด (ห่าง ≤ 2px)
 * แอป (UA ArenaApp/1) + เบราว์เซอร์ปกติ · จอ 344 (Samsung จอหน้า) ตัวหนังสือ 130%
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const SHOTS = "docs/review/photo-viewer";
mkdirSync(SHOTS, { recursive: true });
const APP_UA = "Mozilla/5.0 (Linux; Android 14; SM-F946B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 ArenaApp/1.0.3";
const room = (br: string) => `/chat/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { photoRooms: Record<string, string> }).photoRooms[br])}`;
const arenaBack = (p: Page) => p.evaluate(() => (window as unknown as { __arenaBack?: () => string }).__arenaBack?.() ?? "missing");
const viewer = (p: Page) => p.getByTestId("photo-viewer");
const fromBottom = (p: Page) => p.locator(".msgs").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

/** รูปทดสอบสูงพอให้เห็นผลการเลื่อน (สร้างจาก canvas ในหน้า) */
async function tallPng(p: Page): Promise<Buffer> {
  const b64 = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 800;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 600, 800);
    grad.addColorStop(0, "#f5f5f5");
    grad.addColorStop(1, "#fafafa");
    g.fillStyle = grad;
    g.fillRect(0, 0, 600, 800);
    g.fillStyle = "#222";
    g.font = "64px sans-serif";
    g.fillText("PHOTO", 180, 420);
    return c.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(b64, "base64");
}

async function textZoom(p: Page, pct: number) {
  await p.addInitScript((z) => {
    const apply = () => document.documentElement.style.setProperty("font-size", `${z}%`);
    document.addEventListener("DOMContentLoaded", apply);
  }, pct);
}

test.describe.configure({ mode: "serial" });

for (const app of [true, false]) {
  test(`แตะรูป = ดูทับหน้าเดิม · ปิดได้ทุกวิธี · ห้อง/ตำแหน่งเลื่อนเดิม (${app ? "แอป ArenaApp/1" : "เบราว์เซอร์"})`, async ({ browser, browserName }) => {
    test.skip(app && browserName !== "chromium", "UA แอป = Android WebView (Chromium)");
    const ctx = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: "block",
      viewport: { width: 344, height: 740 },
      hasTouch: true,
      storageState: `${STATE}/pv-${browserName}.json`,
      baseURL: "https://localhost:8790",
      ...(app ? { userAgent: APP_UA } : {}),
    });
    await ctx.addCookies([{ name: "lang", value: "en", url: "https://localhost:8790" }]);
    const p = await ctx.newPage();
    await textZoom(p, 130);
    await p.goto(room(browserName));
    await p.waitForSelector(".composer textarea");
    // ส่งรูปในเทสต์แรกของแต่ละเบราว์เซอร์ (ห้องของบัญชีนี้ต่อเบราว์เซอร์ · chromium = รอบแอป · อื่น = รอบเบราว์เซอร์) + ข้อความต่อท้ายให้เลื่อนได้
    if (app || browserName !== "chromium") {
      await p.waitForLoadState("networkidle");
      const n0 = await p.locator(".msg img.att").count();
      const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
      await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "tall.png", mimeType: "image/png", buffer: await tallPng(p) });
      await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
      expect((await up).status()).toBe(201);
      await expect(p.locator(".msg img.att")).toHaveCount(n0 + 1, { timeout: 10_000 });
      for (const t of ["after photo 1", "after photo 2", "after photo 3"]) {
        const tag = `${t} · ${Date.now()}`;
        await p.fill(".composer textarea", tag);
        await p.locator(".composer form button[type=submit]").click();
        await expect(p.locator(".msg[data-mid] .bubble", { hasText: tag }).last()).toBeVisible();
      }
    }
    const thumb = p.locator(".msg img.att").last();
    await thumb.scrollIntoViewIfNeeded();
    await expect(thumb).toBeVisible();
    // รอรูปในห้องโหลดครบก่อน (รูปที่เพิ่งโหลดเสร็จตอนอยู่ท้ายแชทจะเลื่อนลงล่างตามที่ตั้งใจ · ไม่ใช่ผลของตัวดูรูป)
    await expect.poll(() => p.locator(".msg img.att").evaluateAll((xs) => xs.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalHeight > 0)), { timeout: 10_000 }).toBe(true);
    await p.waitForTimeout(300);
    await p.evaluate(() => ((window as unknown as { __pvMark: number }).__pvMark = 1));
    const url = p.url();
    let top = 0;
    const hist = await p.evaluate(() => history.length);

    const open = async () => {
      await thumb.click();
      await expect(viewer(p)).toBeVisible();
      top = await p.locator(".msgs").evaluate((el) => el.scrollTop); // ตำแหน่งตอนเปิด (Playwright เลื่อนรูปเข้าจอก่อนคลิก)
      expect(p.url()).toBe(url);
      await expect(viewer(p)).toHaveAttribute("role", "dialog");
      await expect(p.getByTestId("photo-viewer-img")).toBeVisible();
    };
    const closed = async (how: string) => {
      await expect(viewer(p), how).toHaveCount(0);
      expect(p.url(), how).toBe(url);
      expect(await p.evaluate(() => (window as unknown as { __pvMark?: number }).__pvMark), `${how}: ห้องไม่โหลดใหม่`).toBe(1);
      await expect.poll(() => p.evaluate(() => (history.state as { __arenaLayer?: string } | null)?.__arenaLayer ?? null), { message: `${how}: ไม่ทิ้งขั้น history` }).toBeNull();
      expect(Math.abs((await p.locator(".msgs").evaluate((el) => el.scrollTop)) - top), `${how}: ตำแหน่งเลื่อนเดิม`).toBeLessThanOrEqual(2);
    };

    // ปุ่มปิด: ≥44px · อยู่ในจอ · ไม่ชนขอบบน · โฟกัสกลับที่รูปเดิม
    await open();
    const box = (await p.getByTestId("photo-viewer-close").boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(344);
    if (browserName === "chromium") await p.screenshot({ path: `${SHOTS}/open-344-130-${app ? "app" : "web"}.png` });
    await p.getByTestId("photo-viewer-close").click();
    await closed("ปุ่มปิด");
    await expect.poll(() => p.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("photo-thumb");

    // Esc
    await open();
    await p.keyboard.press("Escape");
    await closed("Esc");

    // แตะพื้นว่าง (ขอบล่างของจอ นอกรูป)
    await open();
    await viewer(p).click({ position: { x: 20, y: 720 } });
    await closed("แตะพื้นว่าง");

    // ปัดลง
    await open();
    const img = (await p.getByTestId("photo-viewer-img").boundingBox())!;
    const cx = img.x + img.width / 2;
    const cy = img.y + img.height / 2;
    await p.mouse.move(cx, cy);
    await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(cx, cy + i * 20);
    await p.mouse.up();
    await closed("ปัดลง");

    // ปุ่มย้อนกลับของเบราว์เซอร์ = ปิดรูป อยู่ห้องเดิม
    await open();
    await p.goBack();
    await closed("ย้อนกลับ");

    // ปุ่มย้อนกลับของแอป (__arenaBack): มีรูป = handled · ไม่มีอะไรเปิด ไม่อยู่ในสาย = ""
    await open();
    expect(await arenaBack(p)).toBe("handled");
    await closed("__arenaBack");
    expect(await arenaBack(p)).toBe("");

    // เปิด/ปิดหลายรอบแล้ว history ไม่บวม (ขั้นที่เพิ่มถูกถอยออกทุกครั้ง)
    expect(await p.evaluate(() => history.length)).toBeLessThanOrEqual(hist + 1);
    await ctx.close();
  });
}

test("เปิดห้องที่มีรูปโหลดช้า 1.2 วิ → อยู่ล่างสุด (ห่าง ≤ 2px) · เลื่อนอ่านของเก่าอยู่ = ไม่กระโดด", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 344, height: 740 }, storageState: `${STATE}/pv-${browserName}.json`, baseURL: "https://localhost:8790" });
  const p = await ctx.newPage();
  await textZoom(p, 100);
  // รูปเป็นข้อความล่าสุดของห้อง (กรณีจริง: ไม่มีข้อความหลังรูปให้เบราว์เซอร์ยึดตำแหน่ง)
  await p.goto(room(browserName));
  await p.waitForSelector(".composer textarea");
  await p.waitForLoadState("networkidle");
  const n0 = await p.locator(".msg img.att").count();
  const up = p.waitForResponse((r) => r.url().includes("/chat/api/upload"));
  await p.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({ name: "last.png", mimeType: "image/png", buffer: await tallPng(p) });
  await p.getByTestId("photo-send").click(); // #photo-multi: หน้าดูก่อนส่ง
  expect((await up).status()).toBe(201);
  await expect(p.locator(".msg img.att")).toHaveCount(n0 + 1, { timeout: 10_000 });
  // หน้าดูก่อนส่งปิดแล้วถอย history 1 ขั้น · รอให้จบก่อน ไม่งั้น reload โดนตัด
  await expect(p.getByTestId("photo-sheet")).toHaveCount(0);
  await p.waitForFunction(() => !(history.state as { __arenaLayer?: string } | null)?.__arenaLayer);
  await ctx.route(/\/chat\/(api\/media|m)\//, async (r) => {
    await new Promise((ok) => setTimeout(ok, 1200));
    await r.continue();
  });
  const loaded = p.waitForResponse((r) => /\/chat\/(api\/media|m)\//.test(r.url()), { timeout: 20_000 });
  await p.reload();
  await p.waitForSelector(".msg img.att");
  await loaded;
  await expect.poll(() => p.locator(".msg img.att").last().evaluate((i: HTMLImageElement) => i.complete && i.naturalHeight > 0), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => fromBottom(p), { timeout: 5000 }).toBeLessThanOrEqual(2);
  if (browserName === "chromium") await p.screenshot({ path: `${SHOTS}/room-bottom-344-100.png` });

  // คนที่เลื่อนขึ้นไปอ่านอยู่ → รูปโหลดใหม่ไม่ดึงลง
  await p.locator(".msgs").evaluate((el) => (el.scrollTop = 0, el.dispatchEvent(new Event("scroll"))));
  await p.locator(".msg img.att").first().evaluate((i: HTMLImageElement) => new Promise<void>((ok) => {
    i.addEventListener("load", () => ok(), { once: true });
    i.src = `${i.src.split("?")[0]}?r=${Date.now()}`;
  }));
  expect(await p.locator(".msgs").evaluate((el) => el.scrollTop)).toBeLessThanOrEqual(2);
  await ctx.close();
});

test("#chat-bottom-stick: รูปขยายก่อน event เลื่อนมาถึง = ยังอยู่ล่างสุด · เลื่อนขึ้นแค่ 48px = รูปโหลดเสร็จไม่ดึงลง · เลื่อนกลับลง = ตามต่อ", async ({ browser, browserName }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 344, height: 740 }, storageState: `${STATE}/pv-${browserName}.json`, baseURL: "https://localhost:8790" });
  const p = await ctx.newPage();
  await p.goto(room(browserName));
  await p.waitForSelector(".msg img.att");
  await p.waitForLoadState("networkidle");
  await expect.poll(() => fromBottom(p)).toBeLessThanOrEqual(2);
  const r = await p.locator(".msgs").evaluate(async (el) => {
    const frames = () => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
    const last = el.querySelector<HTMLElement>(".msg:last-child")!;
    const grow = (px: number) => (last.style.paddingBottom = `${px}px`);
    const loaded = () => el.querySelector("img.att")!.dispatchEvent(new Event("load"));
    const gap = () => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight);
    // รูปแรกเสร็จ → แอปเลื่อนลง · รูปที่สองขยายก่อน event scroll → แล้วจึงโหลดเสร็จ
    grow(150);
    loaded();
    grow(450);
    await frames();
    loaded();
    await frames();
    const race = gap();
    el.scrollTop -= 48;
    await frames();
    const top = el.scrollTop;
    loaded();
    await frames();
    const moved = Math.round(el.scrollTop - top);
    el.scrollTop = el.scrollHeight;
    await frames();
    grow(750);
    loaded();
    await frames();
    return { race, moved, again: gap() };
  });
  expect(r.race).toBeLessThanOrEqual(2);
  expect(r.moved).toBe(0);
  expect(r.again).toBeLessThanOrEqual(2);
  await ctx.close();
});
