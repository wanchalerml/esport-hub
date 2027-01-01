/**
 * #links-tap-outside (issue #268): ลิงก์ในแชทกดจริงแล้วเปิดหน้าใหม่ที่ปลายทางถูก · แตะที่ว่าง = เมนูปิดอย่างเดียว
 * คู่ lk ↔ lm ต่อเบราว์เซอร์ (เพื่อน → เลิกเป็นเพื่อนกลางทาง) · เว็บปลายทางจำลองด้วย route
 */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SITE = "https://links.example";
const CARD = "https://rrevx.com/p/e2e-tap";
test.describe.configure({ mode: "serial" });
type Data = { linkDm: Record<string, { room: string; peer: string }>; nameTap: Record<string, { group: string; tb: string }> };
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as Data;

async function open(b: Browser, who: string, path: string, { w = 390, h = 800, lang = "th" } = {}) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, hasTouch: true, storageState: `${STATE}/${who}.json` });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  for (const site of [`${SITE}/**`, "https://rrevx.com/**"]) await ctx.route(site, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>ปลายทาง</h1>" }));
  const p = await ctx.newPage();
  await p.goto(path);
  return { ctx, p };
}
const roomPath = (r: string) => `/chat/c/${encodeURIComponent(r)}`;
const send = (p: Page, room: string, content: string) =>
  p.evaluate(
    async ([r, content]) => {
      const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
      const res = await fetch(`/chat/api/rooms/${encodeURIComponent(r)}/messages`, { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ nonce: crypto.randomUUID(), content }) });
      if (!res.ok) throw new Error(await res.text());
    },
    [room, content],
  );
/** แตะแล้วต้องมีหน้าใหม่ที่ปลายทางนี้ · หน้าเดิมอยู่ที่เดิม */
async function opens(ctx: BrowserContext, p: Page, tap: () => Promise<void>, url: string) {
  const here = p.url();
  const [tab] = await Promise.all([ctx.waitForEvent("page"), tap()]);
  await expect(tab.locator("h1")).toHaveText("ปลายทาง");
  expect(tab.url()).toBe(url);
  await tab.close();
  expect(p.url()).toBe(here);
}
const ask = (p: Page) => p.getByTestId("link-ask");

test("ลิงก์จากเพื่อน/ของตัวเอง = หน้าใหม่ทันที (ข้อความ · การ์ด · หน้ารวม) · เลิกเป็นเพื่อน = ถามก่อนพร้อมโดเมน · แอปมี openLink = ใช้ตัวนั้น", async ({ browser }, info) => {
  const { room, peer } = data().linkDm[info.project.name];
  const b = await open(browser, `lm-${info.project.name}`, roomPath(room));
  await send(b.p, room, `ดูกติกา ${SITE}/rules?a=1&b=2 นะ`);
  await send(b.p, room, CARD);
  await send(b.p, room, "หลอกตา https://аpple.com/id");
  const { ctx, p } = await open(browser, `lk-${info.project.name}`, roomPath(room));
  await send(p, room, `ของฉัน ${SITE}/mine`);
  const link = (t: string) => p.locator(".msg .text a", { hasText: t }).first();
  await opens(ctx, p, () => link("/rules").click(), `${SITE}/rules?a=1&b=2`);
  await opens(ctx, p, () => link("/mine").click(), `${SITE}/mine`);
  await opens(ctx, p, () => p.getByTestId("link-card").click(), CARD);
  await expect(link("/id")).toHaveText("https://xn--pple-43d.com/id");
  await p.locator("header .menu > button:visible").click();
  await p.getByTestId("menu-media").click();
  await p.getByTestId("media-link").click();
  await opens(ctx, p, () => p.getByTestId("media-item").filter({ hasText: "/rules" }).locator("a").click(), `${SITE}/rules?a=1&b=2`);

  // แอป Android รุ่นที่มีสะพาน: เรียก openLink ไม่เปิดหน้าใหม่เอง
  await p.getByTestId("media-close").click();
  await expect(p.getByTestId("room-media")).toHaveCount(0);
  await p.evaluate(() => Object.assign(window, { __opened: [], ArenaAndroid: { openLink: (x: string) => void (window as unknown as { __opened: string[] }).__opened.push(x) } }));
  await link("/rules").click();
  expect(await p.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([`${SITE}/rules?a=1&b=2`]);
  expect(ctx.pages()).toHaveLength(1);

  // ไม่ใช่เพื่อนแล้ว + ไม่มีเซิร์ฟเวอร์ร่วม = ถามก่อน · ของตัวเองยังเปิดทันที
  await p.evaluate(async (id) => {
    const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
    await fetch(`/chat/api/friends/${id}`, { method: "DELETE", headers: { "x-csrf-token": csrf } });
  }, peer);
  await p.reload();
  await opens(ctx, p, () => link("/mine").click(), `${SITE}/mine`);
  await link("/rules").click();
  await expect(ask(p)).toContainText("เปิด links.example ไหม");
  await ask(p).getByRole("button", { name: "ยกเลิก" }).click();
  await expect(ask(p)).toHaveCount(0);
  expect(ctx.pages()).toHaveLength(1);
  await link("/id").click();
  await expect(ask(p)).toContainText("เปิด xn--pple-43d.com ไหม");
  await p.keyboard.press("Escape");
  await expect(ask(p)).toHaveCount(0);
  await p.getByTestId("link-card").click();
  await expect(ask(p)).toContainText("เปิด rrevx.com ไหม");
  await opens(ctx, p, () => p.getByTestId("link-ask-open").click(), CARD);
  await expect(ask(p)).toHaveCount(0);

  // แผ่นถาม: 6 ภาษา × 320/360/390/1280 ไม่ล้น ปุ่ม ≥ 44
  for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    await p.reload();
    await link("/rules").click();
    for (const w of [320, 360, 390, 1280]) {
      await p.setViewportSize({ width: w, height: 760 });
      await expect(ask(p)).toContainText("links.example");
      const bad = await ask(p).evaluate((e) => [...e.querySelectorAll<HTMLElement>(".card, .card *")].filter((x) => x.getBoundingClientRect().right > innerWidth + 1 || x.scrollWidth > x.clientWidth + 1 || (x.matches(".btn") && x.getBoundingClientRect().height < 43.5)).map((x) => x.textContent));
      expect(bad, `${lang} ${w}`).toEqual([]);
    }
  }
  await ctx.close();
  await b.ctx.close();
});

const button = (p: Page) => p.locator("header .menu > button:visible");
type Menu = { name: string; on: (p: Page) => Promise<void>; box: (p: Page) => Locator };
const ROOM: Menu[] = [
  { name: "⋯ หัวห้อง", on: (p) => button(p).click(), box: (p) => p.locator(".menu-pop") },
  { name: "ถ่ายรูป/คลังรูป", on: (p) => p.getByTestId("attach-btn").click(), box: (p) => p.getByTestId("attach-menu") },
  { name: "สติกเกอร์", on: (p) => p.getByTestId("quick-sticker").click(), box: (p) => p.locator(".stk-picker") },
  { name: "+", on: (p) => p.getByTestId("plus-btn").click(), box: (p) => p.getByTestId("plus-sheet") },
];
/** ลิงก์ที่มองเห็นและไม่มีอะไรบัง ณ ตอนนี้ (กลางลิงก์) */
const bareLink = async (p: Page, sel = ".msg .text a") => {
  const find = () =>
    p.evaluate((sel) => {
      for (const a of document.querySelectorAll(sel)) {
        for (const r of a.getClientRects()) {
          const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
          if (document.elementFromPoint(x, y) === a) return { x, y };
        }
      }
      return null;
    }, sel);
  // ห้องเพิ่งเลื่อน/จัดวางใหม่หลังเปิดเมนู → รอให้ตำแหน่งนิ่ง 2 ครั้งติดกัน
  let at: { x: number; y: number } | null = null;
  await expect.poll(async () => {
    const was = JSON.stringify(at);
    at = await find();
    return at !== null && JSON.stringify(at) === was;
  }, { message: "ต้องมีลิงก์ให้ลองแตะ", timeout: 5000 }).toBe(true);
  return at!;
};

test("ทุกเมนูในห้อง: เปิด → แตะลิงก์ในแชท = ปิดอย่างเดียว ไม่เปิดลิงก์ · Esc/ย้อนกลับของแอปปิดได้ โฟกัสกลับปุ่ม", async ({ browser }, info) => {
  const { room } = data().linkDm[info.project.name];
  const { ctx, p } = await open(browser, `lk-${info.project.name}`, roomPath(room));
  for (let i = 0; i < 6; i++) await send(p, room, `กับดัก ${SITE}/trap`);
  await expect(p.locator(".msg .text a", { hasText: "/trap" })).toHaveCount(6);
  for (const [w, h] of [[320, 720], [360, 760], [390, 800], [1280, 800]]) {
    await p.setViewportSize({ width: w, height: h });
    // จอแคบซ่อนปุ่มใช้บ่อย (วัดใหม่หลังเปลี่ยนขนาด): เมนูกล้องไม่มีทางเปิด · สติกเกอร์เปิดจาก +
    if (w >= 360) await expect(p.getByTestId("quick-sticker"), `ปุ่มใช้บ่อย ${w}`).toBeVisible();
    else await expect(p.getByTestId("quick-sticker")).toBeHidden();
    const quick = w >= 360;
    const menus = quick ? ROOM : [ROOM[0], { ...ROOM[2], on: async (x: Page) => (await x.getByTestId("plus-btn").click(), x.getByTestId("plus-sticker").click()) }, ROOM[3]];
    for (const m of menus) {
      for (const how of w === 1280 ? (["mouse"] as const) : (["touch", "mouse"] as const)) {
        await m.on(p);
        await expect(m.box(p), `${m.name} ${w}`).toBeVisible();
        const at = await bareLink(p);
        if (how === "touch") await p.touchscreen.tap(at.x, at.y);
        else await p.mouse.click(at.x, at.y);
        await expect(m.box(p), `${m.name} ${w} ${how}`).toHaveCount(0);
      }
    }
  }
  await p.waitForTimeout(500);
  expect(ctx.pages(), "แตะปิดเมนูต้องไม่เปิดลิงก์").toHaveLength(1);
  await expect(p.getByTestId("msg-sheet")).toHaveCount(0);
  // แตะครั้งถัดไปใช้งานได้ตามปกติ
  const at = await bareLink(p, '.msg .text a[href$="/trap"]'); // ของตัวเอง = ไม่ถาม (ลิงก์ของเพื่อนเก่าจากเทสต์แรกต้องถาม)
  await opens(ctx, p, () => p.mouse.click(at.x, at.y), `${SITE}/trap`);

  for (const m of ROOM) {
    await m.on(p);
    await expect(m.box(p)).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(m.box(p), `${m.name} Esc`).toHaveCount(0);
    expect(await p.evaluate(() => document.activeElement?.hasAttribute("aria-expanded")), `${m.name} โฟกัสกลับปุ่ม`).toBe(true);
    await m.on(p);
    await expect(m.box(p)).toBeVisible();
    expect(await p.evaluate(() => (window as unknown as { __arenaBack: () => string }).__arenaBack())).toBe("handled");
    await expect(m.box(p), `${m.name} ย้อนกลับ`).toHaveCount(0);
  }
  await ctx.close();
});

test("แถบพิมพ์: แตะปุ่มอื่น = เปลี่ยนเมนูในแตะเดียว · แตะช่องพิมพ์ = ปิดแล้วพิมพ์ได้ · เปิดได้ครั้งละ 1 · ฟอร์มรายงานค้าง = ไม่ปิดเอง · ผลค้นหา", async ({ browser }, info) => {
  const { room } = data().linkDm[info.project.name];
  const { ctx, p } = await open(browser, `lk-${info.project.name}`, roomPath(room));
  const opened = () => p.locator(".menu-pop, [data-testid=attach-menu], .stk-picker, [data-testid=plus-sheet]");
  await ROOM[1].on(p);
  await ROOM[2].on(p); // กล้อง → สติกเกอร์
  await expect(ROOM[2].box(p)).toBeVisible();
  await expect(opened()).toHaveCount(1);
  await ROOM[1].on(p); // สติกเกอร์ → กล้อง
  await expect(ROOM[1].box(p)).toBeVisible();
  await expect(opened()).toHaveCount(1);
  await ROOM[1].on(p); // ปุ่มเดิม = ปิด
  await expect(opened()).toHaveCount(0);
  await button(p).focus();
  await p.keyboard.press("Enter");
  await p.getByTestId("attach-btn").focus();
  await p.keyboard.press("Enter"); // คีย์บอร์ดก็เปิดได้ครั้งละ 1
  await expect(ROOM[1].box(p)).toBeVisible();
  await expect(opened()).toHaveCount(1);
  await p.locator(".composer textarea").click();
  await expect(opened()).toHaveCount(0);
  await p.keyboard.type("พิมพ์ต่อ");
  await expect(p.locator(".composer textarea")).toHaveValue("พิมพ์ต่อ");

  await button(p).click();
  await p.locator(".menu-pop").getByRole("button", { name: "รายงาน" }).or(p.locator(".menu-pop > button", { hasText: "รายงาน" })).first().click();
  await p.locator(".menu-pop form input").fill("กรอกค้างไว้");
  await p.locator(".msgs").click({ position: { x: 4, y: 4 } });
  await expect(p.locator(".menu-pop form input")).toHaveValue("กรอกค้างไว้");
  await p.locator(".menu-pop form").getByRole("button", { name: "ยกเลิก" }).click();

  await send(p, room, `หาคำนี้ ${SITE}/find`);
  await p.getByTestId("menu-search").click();
  await p.locator(".chat-search input").fill("หาคำนี้");
  await expect(p.getByTestId("search-list")).toBeVisible();
  const at = await bareLink(p).catch(() => null);
  if (at) await p.mouse.click(at.x, at.y);
  else await p.locator(".composer textarea").click();
  await expect(p.getByTestId("search-list")).toHaveCount(0);
  await expect(p.getByTestId("chat-search")).toBeVisible();
  expect(ctx.pages()).toHaveLength(1);
  await ctx.close();
});

test("เมนูกลุ่ม · เมนูชื่อผู้ส่ง · เมนูโพสต์ไทม์ไลน์: แตะนอก = ปิดอย่างเดียว · ถามลบค้าง = ไม่ปิดเอง", async ({ browser }, info) => {
  const br = info.project.name;
  const g = await open(browser, `ta-${br}`, roomPath(data().nameTap[br].group));
  const author = g.p.getByTestId("msg-author").first();
  await expect(author).toBeVisible();
  const url = g.p.url();
  await button(g.p).click();
  await expect(g.p.locator(".menu-pop")).toBeVisible();
  await author.click(); // ใต้นิ้ว = ชื่อผู้ส่ง (ปกติพาไป DM)
  await expect(g.p.locator(".menu-pop")).toHaveCount(0);
  await author.click({ button: "right" });
  await expect(g.p.getByTestId("name-menu")).toBeVisible();
  await g.p.getByTestId("msg-avatar").first().click();
  await expect(g.p.getByTestId("name-menu")).toHaveCount(0);
  await g.p.waitForTimeout(300);
  expect(g.p.url()).toBe(url);
  await g.ctx.close();

  const t = await open(browser, `lk-${br}`, "/chat/timeline/new");
  await t.p.getByTestId("who-me").check();
  await t.p.getByTestId("post-body").fill(`แตะนอก ${Date.now()}`);
  await t.p.getByTestId("post-send").click();
  const card = t.p.getByTestId("post").first();
  await card.getByTestId("post-menu").click();
  await expect(card.locator(".tl-menu")).toBeVisible();
  await card.locator("h2 a").click(); // ใต้นิ้ว = ลิงก์โปรไฟล์
  await expect(card.locator(".tl-menu")).toHaveCount(0);
  expect(t.p.url()).not.toContain("/u/");
  await card.getByTestId("post-menu").click();
  await card.getByTestId("post-delete").click();
  await card.locator(".tl-body").click();
  await expect(card.getByTestId("post-delete-yes")).toBeVisible();
  await card.getByTestId("post-delete-yes").click();
  await expect(card).toHaveCount(0);
  await t.ctx.close();
});
