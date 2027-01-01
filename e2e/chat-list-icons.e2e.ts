/**
 * #chat-list-icons (issue #271): ไอคอนชนิดข้อความล่าสุดแทนอีโมจี · ⋯ มาแทนเวลา ไม่ทับหมุด/ป้ายจำนวน · ขนาดตัวหนังสือ 70–150% ไม่ล้น
 * ยิงเหตุการณ์ผ่านสาย realtime จำลอง (รูปแบบเดียวกับที่ห้องเขียน) ให้ครบทุกชนิดในแถวจริง ไม่แตะข้อมูลของเทสต์อื่น
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page, type WebSocketRoute } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/chat-list-icons";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string };
const WORDS = { voice: "🎤 0:12", missed: "📞", missedVideo: "📹", photo: "📷 3", file: "📎 ใบเสนอราคา-มกราคม-2570-ฉบับแก้ไขครั้งที่สอง.pdf", location: "📍", contact: "👤 คอนแทค", sticker: "🙂" };

const open = async (b: Browser, o: { width?: number; lang?: string; theme?: string; look?: string; size?: string } = {}) => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 390, height: 844 }, storageState: `${STATE}/nok.json` });
  await ctx.addCookies(Object.entries({ lang: o.lang ?? "th", arena_theme: o.theme ?? "light", arena_look: o.look ?? "glass-b" }).map(([name, value]) => ({ name, value, url: BASE })));
  if (o.size) await ctx.addInitScript((v) => localStorage.setItem("aaiixz-text-size", v), o.size);
  const p = await ctx.newPage();
  let ws: WebSocketRoute | undefined;
  let seq = 0;
  const rooms: Record<string, number> = {};
  await p.routeWebSocket(/\/api\/hub/, (r) => {
    ws = r;
    r.send(JSON.stringify({ t: "hello", seq, badge: { total: 0, rooms: {} } }));
  });
  await p.goto(`${BASE}/chat/home`);
  await expect.poll(() => !!ws).toBe(true);
  const say = async (room: string, preview: string, x: { mine?: boolean; count?: number } = {}) => {
    if (x.count) rooms[room] = x.count;
    ws!.send(JSON.stringify({ t: "ev", seq: ++seq, badge: { total: Object.values(rooms).reduce((a, c) => a + c, 0), rooms }, ev: { t: "chat", room, at: Date.now(), preview, author: "x", authorName: "Ton", mine: !!x.mine } }));
  };
  return { p, say, row: (room: string) => p.locator(".chatrow-wrap", { has: p.locator(`a[href$="${encodeURIComponent(room)}"]`) }) };
};
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("ครบ 8 ชนิด: ไอคอน 24px + คำ ไม่มีอีโมจิ · คนโทรเอง = ไม่มีผู้รับสาย สีปกติ · พิมพ์ 📞 เอง = ข้อความ · ค้นด้วยคำที่เห็น", async ({ browser }) => {
  const { p, say, row } = await open(browser);
  const { dm, group } = data();
  const line = row(dm).locator(".preview");
  const kind = row(dm).getByTestId("row-kind");
  for (const [k, v] of Object.entries(WORDS)) {
    await say(dm, v);
    await expect(kind).toHaveAttribute("data-kind", k);
    const t = await kind.locator(".pv-tile").evaluate((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, bg: getComputedStyle(e).backgroundImage }));
    expect([t.w, t.h]).toEqual([24, 24]);
    expect(t.bg, k).toMatch(/linear-gradient\(135deg, rgb.*rgb/);
    expect(await line.innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
  }
  await say(dm, WORDS.voice);
  await expect(line).toHaveText("ข้อความเสียง 0:12");
  await expect(line.locator(".pv-wave rect")).toHaveCount(12);
  await expect(line.locator(".pv-wave")).toHaveAttribute("aria-hidden", "true");
  await say(dm, WORDS.missed);
  const word = line.locator(".pv-word");
  await expect(word).toHaveText("สายที่ไม่ได้รับ");
  expect(await word.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).fontWeight])).toEqual(["rgb(179, 18, 59)", "600"]);
  await say(dm, WORDS.missedVideo, { mine: true });
  await expect(word).toHaveText("ไม่มีผู้รับสาย");
  expect(await word.evaluate((e) => getComputedStyle(e).color === getComputedStyle(e.closest(".preview")!).color)).toBe(true);
  await say(dm, "\u2060📞");
  await expect(line).toHaveText("📞");
  await expect(kind).toHaveCount(0);
  // กลุ่ม: ชื่อคนส่งนำหน้าเหมือนเดิม · ค้นหาด้วยคำที่เห็น
  await say(group, WORDS.photo);
  await expect(row(group).locator(".preview")).toContainText("Ton: รูปภาพ ×3");
  await p.locator("input.search").fill("รูป");
  await expect(row(group)).toBeVisible();
  await expect(row(dm)).toHaveCount(0);
  await p.context().close();
});

test("คอม: ชี้/โฟกัส = ⋯ มาแทนเวลา ≥44px · แถวไม่ขยับ · หมุดและป้ายจำนวนไม่โดนทับ", async ({ browser }) => {
  for (const width of [390, 1280]) {
    const { p, say, row } = await open(browser, { width });
    test.skip(!(await p.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)), "เครื่องไม่มีเมาส์");
    const r = row(data().dm);
    await say(data().dm, WORDS.missed, { count: 3 });
    await expect(r.locator(".unread-count")).toHaveText("3");
    // ปักหมุดเฉพาะหน้าจอนี้ (ไม่บันทึกลงบัญชีที่เทสต์อื่นใช้)
    await p.route("**/api/chats/pins", (x) => x.fulfill({ json: { ok: true } }));
    await r.locator(".chatrow").click({ button: "right" });
    await p.getByTestId("pin-toggle").click();
    await expect(r.locator(".row-pin")).toBeVisible();
    await p.mouse.move(0, 0);
    await expect(r.locator(".time")).toBeVisible();
    const title = await r.locator(".title").boundingBox();
    await r.hover();
    const more = r.getByTestId("chatrow-more");
    await expect(more).toBeVisible();
    await expect(r.locator(".time")).toBeHidden();
    expect(await r.locator(".title").boundingBox()).toEqual(title);
    const [b, pin, time, count] = await Promise.all([more, r.locator(".row-pin"), r.locator(".time"), r.locator(".unread-count")].map(async (l) => (await l.boundingBox())!));
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    expect(pin.x + pin.width).toBeLessThanOrEqual(b.x);
    expect(Math.abs(b.y + b.height / 2 - (time.y + time.height / 2))).toBeLessThanOrEqual(3); // ⋯ อยู่บรรทัดเดียวกับเวลา
    const icon = (await more.locator("svg").boundingBox())!;
    expect(icon.y + icon.height).toBeLessThanOrEqual(count.y);
    await more.click();
    await expect(p.getByTestId("pin-sheet")).toBeVisible();
    await p.keyboard.press("Escape");
    // คีย์บอร์ด
    await p.mouse.move(0, 0);
    await p.locator("input.search").focus();
    for (let i = 0; i < 12 && !(await r.evaluate((e) => e.contains(document.activeElement))); i++) await p.keyboard.press("Tab");
    await expect(more).toBeVisible();
    await expect(r.locator(".time")).toBeHidden();
    await p.context().close();
  }
});

test("320/390/1280 · ตัวหนังสือ 70 และ 150% · 6 ภาษา: ไม่ล้น ไอคอนและคำยังเห็น", async ({ browser }) => {
  test.slow();
  const { dm, group } = data();
  const cases = [
    ...[320, 390, 1280].flatMap((width) => ["70", "150"].map((size) => ({ width, size, lang: "th" }))),
    ...["en", "zh-Hans", "ko", "lo", "vi"].map((lang) => ({ width: 320, size: "150", lang })),
  ];
  for (const c of cases) {
    const { p, say, row } = await open(browser, c);
    await say(group, WORDS.photo, { count: 120 });
    for (const v of [WORDS.missedVideo, WORDS.file, WORDS.voice]) {
      await say(dm, v, { count: 120 });
      // วัดพร้อมกันในเฟรมเดียว (แถวเลื่อนขึ้นบนสุดระหว่างวัดทีละตัว = เทียบคนละตำแหน่ง)
      const [box, tile] = await row(dm).locator(".preview:has(.pv-tile)").evaluate((el) => [el, el.querySelector(".pv-tile")!].map((x) => x.getBoundingClientRect().toJSON() as DOMRect));
      const tag = `${c.lang} ${c.width} ${c.size}% ${v}`;
      expect(tile.x + tile.width, tag).toBeLessThanOrEqual(box.x + box.width);
      expect(tile.y + 0.5, tag).toBeGreaterThanOrEqual(box.y);
      expect(tile.y + tile.height - 0.5, tag).toBeLessThanOrEqual(box.y + box.height);
      expect(await wide(p), tag).toBeLessThanOrEqual(0);
    }
    await p.context().close();
  }
});

test("ภาพ: 390/1280 · สว่าง/มืด · 3 พื้นผิว", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "ภาพชุดเดียว");
  mkdirSync(SHOTS, { recursive: true });
  for (const [width, theme, look] of [[390, "light", "glass-b"], [390, "dark", "glass-b"], [1280, "light", "glass-b"], [1280, "dark", "glass-b"], [390, "light", "glass-a"], [390, "dark", "solid"]] as const) {
    const { p, say, row } = await open(browser, { width, theme, look });
    // ใส่ให้ครบทุกชนิดตามจำนวนแถวที่บัญชีนี้มี
    const rooms = await p.locator(".chatrow-wrap > a:visible").evaluateAll((l) => l.map((a) => decodeURIComponent(a.getAttribute("href")!.split("/c/")[1])));
    const all = Object.values(WORDS);
    for (const [i, room] of rooms.slice(0, 8).entries()) await say(room, all[i], i < 2 ? { count: 2 } : {});
    await expect(row(rooms[0]).getByTestId("row-kind")).toBeVisible();
    await p.screenshot({ path: `${SHOTS}/${width}-${theme}-${look}.png` });
    await p.context().close();
  }
});
