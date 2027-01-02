// #name-tap-dm (Kelvin 17:56 11 ธ.ค. "กดที่ชื่อแล้วเข้าหน้าแชทส่วนตัวเลย")
// แตะชื่อ/รูปผู้ส่งในห้องกลุ่ม/ช่อง → DM ทันที (ยังไม่มีห้อง = หน้าร่าง สร้างห้องตอนส่งข้อความแรก) · ปิดรับ DM / เด็กกับคนที่ไม่ใช่เพื่อน → โปรไฟล์ + เพิ่มเพื่อน
// กดค้าง/คลิกขวา = เมนู ดูโปรไฟล์ / โทร / @กล่าวถึง · พื้นที่แตะ ≥ 44 · ย้อนกลับ = ห้องกลุ่มตำแหน่งเดิม · 360 / 1280
// ห้อง DM ที่สร้างเป็นของบัญชี → บัญชีแยกต่อเบราว์เซอร์ (ta/tb-<browser>) และรันเรียงในไฟล์นี้
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Locator, type Page, type WebSocketRoute } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const STATE = ".e2e/state";
const SHOTS = "docs/review/name-tap-dm";
const SCREENS = [
  { w: 360, h: 800, touch: true },
  { w: 1280, h: 800, touch: false },
];
type Tap = { channel: string; group: string; ta: string; tb: string; tc: string; tt: string };
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { nameTap: Record<string, Tap> };
const roomUrl = (room: string) => `/chat/c/${encodeURIComponent(room)}`;

/** ข้อความของผู้ส่งที่มีข้อความนี้ */
const msgOf = (page: Page, text: string) => page.locator(".msg", { hasText: text }).first();

async function openRoom(page: Page, room: string) {
  await page.goto(roomUrl(room));
  await expect(page.locator(".msg").first()).toBeVisible();
}

/** ปัดที่ 0.01px: ตำแหน่งบนจอมีเศษ → เบราว์เซอร์คืนความสูง 44 เป็น 43.99997 */
const px = (n: number) => Math.round(n * 100) / 100;
async function expectHit44(loc: Locator) {
  const r = (await loc.boundingBox())!;
  expect(px(r.height)).toBeGreaterThanOrEqual(44);
  expect(px(r.width)).toBeGreaterThanOrEqual(44);
}

/** กดค้าง 650ms ด้วยนิ้ว (pointer events แบบ touch) */
async function longPress(page: Page, loc: Locator) {
  const box = (await loc.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", isPrimary: true, pointerId: 9, bubbles: true };
  await loc.dispatchEvent("pointerdown", at);
  await page.waitForTimeout(650);
  await loc.dispatchEvent("pointerup", at);
}

/** ตำแหน่งข้อความจากขอบบนของรายการ */
async function topOf(page: Page, text: string) {
  return msgOf(page, text).evaluate((el) => el.getBoundingClientRect().top - el.closest(".msgs")!.getBoundingClientRect().top);
}

for (const s of SCREENS) {
  test.describe(`${s.w}px`, () => {
    test.use({ viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });

    test("แตะชื่อผู้ใหญ่ที่เปิดรับ DM → แชทส่วนตัว · ย้อนกลับ = ห้องกลุ่มตำแหน่งเดิม · พื้นที่แตะ ≥ 44", async ({ browser, browserName }) => {
      const d = data().nameTap[browserName];
      const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
      const page = await ctx.newPage();
      await openRoom(page, d.channel);
      const m = msgOf(page, "B msg 2");
      await m.scrollIntoViewIfNeeded();
      const name = m.getByTestId("msg-author");
      await expect(name).toBeVisible();
      await expectHit44(name);
      await expectHit44(m.getByTestId("msg-avatar"));
      const before = await topOf(page, "B msg 2");
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/room-${s.w}.png` });

      await name.click();
      // 360 = ครั้งแรก (ยังไม่มีห้อง → หน้าร่าง) · 1280 = หลังส่งข้อความแรกแล้ว (ห้องเดิม)
      if (s.w === 360) {
        await page.waitForURL(`**/chat/dm/${d.tb}?from=*`);
        await expect(page.getByTestId("dm-draft")).toBeVisible();
        await page.screenshot({ path: `${SHOTS}/draft-${s.w}.png` });
        // ยังไม่สร้างห้อง (ไม่มีในรายการแชท) จนกว่าจะส่ง
        const oneToOne = await page.evaluate(async () => ((await (await fetch("/chat/api/dms")).json()) as { is_group: number }[]).filter((x) => !x.is_group).length);
        expect(oneToOne).toBe(0);
      } else {
        await page.waitForURL(/\/chat\/c\/dm%3A[0-9a-f-]+\?from=/);
        await expect(page.locator(".bubble", { hasText: "สวัสดีจากการแตะชื่อ" })).toBeVisible();
        await page.screenshot({ path: `${SHOTS}/dm-${s.w}.png` });
      }
      await page.locator(".back").first().click();
      await page.waitForURL(`**${roomUrl(d.channel)}`);
      await expect(msgOf(page, "B msg 2")).toBeInViewport();
      expect(Math.abs((await topOf(page, "B msg 2")) - before)).toBeLessThanOrEqual(24);

      if (s.w === 360) {
        // ส่งข้อความแรก = สร้างห้อง → URL เป็นห้องจริง · ย้อนกลับยังเป็นห้องกลุ่ม
        await msgOf(page, "B msg 2").getByTestId("msg-avatar").click();
        await expect(page.getByTestId("dm-draft")).toBeVisible();
        await page.locator(".composer textarea").fill("สวัสดีจากการแตะชื่อ");
        await page.locator(".dm-draft-send").click();
        await page.waitForURL(/\/chat\/c\/dm%3A[0-9a-f-]+\?from=/);
        await expect(page.locator(".bubble", { hasText: "สวัสดีจากการแตะชื่อ" })).toBeVisible();
        await page.goBack();
        await page.waitForURL(`**${roomUrl(d.channel)}`);
      }
      await ctx.close();
    });

    test("เด็ก / ปิดรับ DM → เปิดโปรไฟล์ + ปุ่มเพิ่มเพื่อน (ไม่สร้างห้อง) · ย้อนกลับ = ห้องกลุ่ม", async ({ browser, browserName }) => {
      const d = data().nameTap[browserName];
      const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
      const page = await ctx.newPage();
      await openRoom(page, d.channel);
      for (const [text, id] of [["T msg 5", d.tt], ["C msg 5", d.tc]] as const) {
        const m = msgOf(page, text);
        await m.scrollIntoViewIfNeeded();
        await m.getByTestId("msg-author").click();
        await page.waitForURL(`**/chat/u/${id}?from=*`);
        await expect(page.getByRole("button", { name: /เพิ่มเพื่อน/ })).toBeVisible();
        if (text.startsWith("T")) await page.screenshot({ path: `${SHOTS}/teen-profile-${s.w}.png` });
        await page.locator(".back").first().click();
        await page.waitForURL(`**${roomUrl(d.channel)}`);
      }
      const dms = await page.evaluate(async () => (await (await fetch("/chat/api/dms")).json()) as { members: string }[]);
      expect(dms.some((x) => x.members.includes(d.tt) || (x.members.includes(d.tc) && x.members.split(",").length === 2))).toBe(false);
      await ctx.close();
    });

    test("กดค้าง (มือถือ) / คลิกขวา (คอม) = เมนู ดูโปรไฟล์ / โทร / @กล่าวถึง · ปุ่ม ≥ 44 · @ ใส่ชื่อในช่องพิมพ์", async ({ browser, browserName }) => {
      const d = data().nameTap[browserName];
      const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
      const page = await ctx.newPage();
      await openRoom(page, d.channel);
      const m = msgOf(page, "B msg 4");
      await m.scrollIntoViewIfNeeded();
      const name = m.getByTestId("msg-author");
      if (s.touch) await longPress(page, name);
      else await name.click({ button: "right" });
      const menu = page.getByTestId("name-menu");
      await expect(menu).toBeVisible();
      expect(page.url()).toContain(roomUrl(d.channel)); // กดค้างไม่เปิด DM
      const items = menu.getByRole("menuitem");
      await expect(items).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        await expect(items.nth(i)).toBeInViewport({ ratio: 1 });
        expect(px((await items.nth(i).boundingBox())!.height)).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: `${SHOTS}/menu-${s.w}.png` });
      await items.nth(2).click();
      await expect(menu).toBeHidden();
      await expect(page.locator(".composer textarea")).toHaveValue(`@e2e_tb_${browserName.slice(0, 2)} `);
      // Esc ปิดเมนู
      if (s.touch) await longPress(page, name);
      else await name.click({ button: "right" });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      // ดูโปรไฟล์ → ย้อนกลับห้องกลุ่ม
      if (s.touch) await longPress(page, name);
      else await name.click({ button: "right" });
      await items.nth(0).click();
      await page.waitForURL(`**/chat/u/${d.tb}?from=*`);
      await page.locator(".back").first().click();
      await page.waitForURL(`**${roomUrl(d.channel)}`);
      await ctx.close();
    });

    test("แชทกลุ่ม (DM กลุ่ม): แตะชื่อเปิดแชทส่วนตัวเหมือนกัน · ปิดรับ DM → โปรไฟล์", async ({ browser, browserName }) => {
      const d = data().nameTap[browserName];
      const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
      const page = await ctx.newPage();
      await openRoom(page, d.group);
      await msgOf(page, "B in group").getByTestId("msg-author").click();
      // ปลายทางสุดท้าย = หน้าร่าง (ยังไม่มีห้อง) หรือห้องเดิม (360 ส่งข้อความแรกไปแล้ว) — /chat/dm/* เป็นแค่ทางผ่านเมื่อมีห้อง อย่ารอแค่ URL
      await expect(page.getByTestId("dm-draft").or(page.locator(".bubble", { hasText: "สวัสดีจากการแตะชื่อ" }))).toBeVisible();
      await page.locator(".back").first().click();
      await page.waitForURL(`**${roomUrl(d.group)}`);
      await msgOf(page, "C in group").getByTestId("msg-author").click();
      await page.waitForURL(`**/chat/u/${d.tc}?from=*`);
      await ctx.close();
    });

    test("กลับเข้าห้องสั้น ๆ ที่จำไว้ในเครื่อง: ไม่มีปุ่มข้อความก่อนหน้าโผล่แวบเดียว (เดิมข้อความกระโดด 46px → แตะชื่อไม่โดน)", async ({ browser, browserName }) => {
      const d = data().nameTap[browserName];
      const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: s.w, height: s.h }, hasTouch: s.touch, isMobile: s.touch });
      const page = await ctx.newPage();
      const older = page.getByRole("button", { name: "โหลดข้อความก่อนหน้า" });
      let held: (() => void)[] | null = null; // ไม่ null = เซิร์ฟเวอร์ยังไม่ตอบ (เห็นแค่ที่จำไว้)
      await page.routeWebSocket(/\/api\/rt\//, (ws) => {
        ws.connectToServer().onMessage((m) => (held ? held.push(() => ws.send(m)) : ws.send(m)));
      });
      await openRoom(page, d.group);
      await expect(older).toHaveCount(0);
      await page.waitForTimeout(800); // จำห้องลงเครื่อง (หน่วง 400ms)
      held = [];
      await openRoom(page, d.group);
      await expect.poll(() => held!.length).toBeGreaterThan(0);
      await expect(older).toHaveCount(0, { timeout: 1 });
      const before = await topOf(page, "C in group");
      for (const f of held) f();
      held = null;
      await page.waitForTimeout(300);
      expect(Math.abs((await topOf(page, "C in group")) - before)).toBeLessThanOrEqual(1);
      await ctx.close();
    });
  });
}

// #chat-pr-sweep-fix173 (KOOL v158): ?call= จากลิงก์ภายนอก = ไม่โทรเอง ต้องแตะยืนยัน · จากเมนู "โทร" ในแอป = โทรเลย (ตั๋วใช้ครั้งเดียว)
test("ลิงก์ ?call=voice ตรง ๆ: ไม่ขอไมค์ · ไม่ส่งสาย · ขึ้นปุ่ม 'โทรหา <ชื่อ>' · เมนู 'โทร' ในแอป = โทรเลย", async ({ browser, browserName }) => {
  const d = data().nameTap[browserName];
  const ctx = await browser.newContext({ storageState: `${STATE}/ta-${browserName}.json`, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
  // นับการขอไมค์/กล้อง + สายที่ส่งทาง WebSocket ตั้งแต่ก่อนหน้าโหลด (แทนที่บน prototype — WebKit ไม่ใช้ค่าที่ตั้งบน instance)
  await ctx.addInitScript(() => {
    const w = window as unknown as { __gum: number; __invites: number };
    w.__gum = 0;
    w.__invites = 0;
    const gum = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = function (this: MediaDevices, c?: MediaStreamConstraints) {
      w.__gum++;
      return gum.call(this, c);
    };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, ...a: Parameters<WebSocket["send"]>) {
      if (typeof a[0] === "string" && a[0].includes('"invite"')) w.__invites++;
      return send.apply(this, a);
    };
  });
  const counts = (p: Page) => p.evaluate(() => ({ gum: (window as unknown as { __gum: number }).__gum, invites: (window as unknown as { __invites: number }).__invites }));
  const page = await ctx.newPage();
  // ลิงก์ที่คนอื่นส่งมา (ห้อง DM ta↔tb สร้างไว้แล้วจากเทสต์ 360 ด้านบน)
  await page.goto(`/chat/dm/${d.tb}?call=voice`);
  const ask = page.getByTestId("call-ask");
  await expect(ask).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]call=/);
  await page.waitForTimeout(2000);
  await expect(page.locator(".call-overlay")).toHaveCount(0);
  expect(await counts(page)).toEqual({ gum: 0, invites: 0 });
  await expect(page.getByTestId("call-confirm")).toBeInViewport();
  expect((await page.getByTestId("call-confirm").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await ask.getByRole("button").nth(1).click(); // ยกเลิก
  await expect(ask).toHaveCount(0);
  expect(await counts(page)).toEqual({ gum: 0, invites: 0 });
  // ลิงก์ตรงซ้ำ = ยังต้องยืนยัน (ไม่มีตั๋วค้าง)
  await page.goto(`/chat/dm/${d.tb}?call=video`);
  await expect(page.getByTestId("call-ask")).toBeVisible();
  expect(await counts(page)).toEqual({ gum: 0, invites: 0 });
  // จากเมนูชื่อในห้องกลุ่ม → "โทร" = เริ่มโทรเอง (ขอไมค์) ไม่ต้องยืนยัน
  await openRoom(page, d.channel);
  const name = msgOf(page, "B msg 4").getByTestId("msg-author");
  await name.scrollIntoViewIfNeeded();
  await name.click({ button: "right" });
  await page.getByTestId("name-menu").getByRole("menuitem").nth(1).click();
  await expect(page).not.toHaveURL(/[?&]call=/);
  await expect.poll(async () => (await counts(page)).gum, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId("call-ask")).toHaveCount(0);
  await ctx.close();
});

// ───── #tap-callback (issue #274): แตะไอคอนสายที่ไม่ได้รับในรายการแชท → ถาม → โทรกลับ ─────
/** ta มองรายการแชทผ่านสาย realtime จำลอง · ไมค์/กล้องจำลอง · ข้อความโทรถูกนับแล้วทิ้ง (ไม่โทรหา tb จริง) */
async function tapPage(browser: Browser, br: string, o: { width?: number; theme?: string; ts?: string } = {}) {
  const ctx = await browser.newContext({ storageState: `${STATE}/ta-${br}.json`, ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: o.width ?? 390, height: 844 } });
  await ctx.addCookies([["lang", "th"], ["arena_theme", o.theme ?? "light"]].map(([name, value]) => ({ name, value, url: "https://localhost:8790" })));
  await ctx.addInitScript((ts) => {
    const w = window as unknown as { __calls: boolean[] };
    w.__calls = [];
    localStorage.setItem("mic-explained", "1");
    if (ts) localStorage.setItem("aaiixz-text-size", ts);
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {} });
    // แปะที่ prototype: WebKit เก็บขยะตัว navigator.mediaDevices แล้วสร้างใหม่ได้ ค่าที่แปะบนตัวมันหาย = ไปเรียกไมค์จริง (ไม่มีในเครื่อง CI) สายไม่ออก
    Object.defineProperty(typeof MediaDevices === "undefined" ? navigator.mediaDevices : MediaDevices.prototype, "getUserMedia", { configurable: true, value: async () => new MediaStream() });
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, ...a: Parameters<WebSocket["send"]>) {
      if (typeof a[0] === "string" && a[0].includes('"t":"call"')) {
        const m = JSON.parse(a[0]) as { action: string; video: boolean };
        if (m.action === "invite") w.__calls.push(m.video);
        return; // ทุกข้อความของสาย: ส่งบางส่วน = server ตอบ no_call แล้วสายจบ
      }
      return send.apply(this, a);
    };
  }, o.ts ?? "");
  const p = await ctx.newPage();
  let ws: WebSocketRoute | undefined;
  let seq = 0;
  await p.routeWebSocket(/\/api\/hub/, (r) => {
    ws = r;
    r.send(JSON.stringify({ t: "hello", seq, badge: { total: 0, rooms: {} } }));
  });
  /** เปิดหน้าใหม่ทั้งหน้า = สาย realtime เส้นใหม่ */
  const nav = async (url: string) => {
    ws = undefined;
    await p.goto(url);
    await expect.poll(() => !!ws).toBe(true);
  };
  const say = async (room: string, preview: string, mine = false) => {
    ws!.send(JSON.stringify({ t: "ev", seq: ++seq, badge: { total: 0, rooms: {} }, ev: { t: "chat", room, at: Date.now(), preview, author: "x", authorName: "Tap B", mine } }));
  };
  const row = (room: string) => p.locator(".chatrow-wrap", { has: p.locator(`a[href$="${encodeURIComponent(room)}"]`) });
  /** สายที่ไม่ได้รับเข้ามา → ปุ่มขึ้น (หน้าเพิ่งเปิด รายการอาจยังไม่ฟัง hub = ส่งซ้ำ) */
  const missed = (room: string, icon: "📞" | "📹" = "📞") =>
    expect(async () => {
      await say(room, icon);
      await expect(row(room).getByTestId("chatrow-call")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
  return { ctx, p, nav, say, missed, row, calls: () => p.evaluate(() => (window as unknown as { __calls: boolean[] }).__calls), tap: (room: string) => row(room).getByTestId("chatrow-call"), sheet: p.getByTestId("row-callback"), go: p.getByTestId("row-callback-go") };
}
async function dmOf({ p, nav }: { p: Page; nav: (url: string) => Promise<void> }, user: string) {
  await nav("/chat/home");
  const id = await p.evaluate(async (user_id) => {
    const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
    return ((await (await fetch("/chat/api/dms", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ user_id }) })).json()) as { id: string }).id;
  }, user);
  await nav(roomUrl(`dm:${id}`));
  return `dm:${id}`;
}

test("#tap-callback: แตะไอคอน → ถาม → โทรกลับครั้งเดียวชนิดตรง · ยกเลิก/Esc/แตะนอก/ย้อนกลับ = ไม่โทร · กลุ่ม โทรเอง พิมพ์อิโมจิ = ไม่มีปุ่ม · รีโหลด = ไม่โทรซ้ำ", async ({ browser, browserName }) => {
  test.setTimeout(90_000);
  const d = data().nameTap[browserName];
  const t = await tapPage(browser, browserName);
  const { p } = t;
  const room = await dmOf(t, d.tb);
  await t.nav("/chat/home");
  for (const [r, text, mine] of [[room, "📞", true], [room, "\u2060📞", false], [room, "🎤 0:12", false], [d.group, "📞", false]] as const) {
    await expect(async () => {
      await t.say(r, text, mine);
      if (text.includes("\u2060")) await expect(t.row(r).locator(".preview")).toHaveText(/📞/, { timeout: 1000 });
      else await expect(t.row(r).getByTestId("row-kind")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await expect(t.tap(r), `${text} ${mine}`).toHaveCount(0);
  }
  await t.missed(room);
  await expect(t.tap(room)).toHaveAccessibleName(/^โทรกลับ Tap B/);
  expect(await p.locator("a button").count()).toBe(0);
  const shut: [string, () => Promise<unknown>][] = [
    ["ยกเลิก", () => t.sheet.getByRole("button", { name: "ยกเลิก" }).click()],
    ["Esc", () => p.keyboard.press("Escape")],
    ["แตะนอก", () => p.mouse.click(195, 20)],
    ["ย้อนกลับของแอป", () => p.evaluate(() => (window as unknown as { __arenaBack: () => string }).__arenaBack())],
  ];
  for (const [how, close] of shut) {
    await t.tap(room).click();
    await expect(t.sheet, how).toContainText("โทรกลับ Tap B");
    await close();
    await expect(t.sheet, how).toHaveCount(0);
    await p.waitForFunction(() => !history.state?.__arenaLayer);
    expect(p.url(), how).toMatch(/\/chat\/home$/);
  }
  // คีย์บอร์ด · คลิกขวา = แผ่นปักหมุด ไม่ใช่แผ่นโทร
  await t.tap(room).focus();
  await p.keyboard.press("Enter");
  await expect(t.sheet).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(t.sheet).toHaveCount(0);
  await longPress(p, t.tap(room));
  await expect(p.getByTestId("pin-sheet")).toBeVisible();
  await expect(t.sheet).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(p.getByTestId("pin-sheet")).toHaveCount(0);
  await t.tap(room).click(); // คลิกของการปล่อยนิ้วหลังกดค้าง = ไม่นับ
  await expect(t.sheet).toHaveCount(0);
  await t.tap(room).click({ button: "right" });
  await expect(p.getByTestId("pin-sheet")).toBeVisible();
  await expect(t.sheet).toHaveCount(0);
  await p.keyboard.press("Escape");
  expect(await t.calls()).toEqual([]);

  for (const [icon, video] of [["📞", false], ["📹", true]] as const) {
    await t.nav("/chat/home");
    await t.missed(room, icon);
    await t.tap(room).click();
    await t.go.dblclick();
    await p.waitForURL(/\/chat\/c\/dm/);
    await expect.poll(t.calls, { timeout: 15_000 }).toEqual([video]);
    await p.waitForTimeout(800);
    expect(await t.calls()).toEqual([video]);
    await expect(p).not.toHaveURL(/call=/);
    await expect(p.getByTestId("call-ask")).toHaveCount(0);
    await p.reload();
    await expect(p.locator(".composer textarea")).toBeVisible();
    await p.waitForTimeout(1200);
    expect(await t.calls(), "รีโหลด").toEqual([]);
    await expect(p.getByTestId("call-ask")).toHaveCount(0);
  }
  // แตะที่อื่นของแถว = เข้าห้อง ไม่โทร
  await t.nav("/chat/home");
  await t.missed(room);
  await t.row(room).locator(".title").click();
  await p.waitForURL(/\/chat\/c\/dm/);
  await p.waitForTimeout(600);
  expect(await t.calls()).toEqual([]);
  await t.ctx.close();
});

test("#tap-callback คอม: ห้องเดียวกันเปิดอยู่ก็โทรได้ · ติดสายอยู่ = บอก ไม่โทรซ้อน · บล็อกแล้ว = เข้าห้องเฉย ๆ", async ({ browser, browserName }) => {
  const d = data().nameTap[browserName];
  const t = await tapPage(browser, browserName, { width: 1280 });
  const { p } = t;
  const room = await dmOf(t, d.tb);
  await expect(p.locator(".composer textarea")).toBeEnabled();
  await t.missed(room);
  await t.tap(room).click();
  await t.go.click();
  await expect.poll(t.calls, { timeout: 15_000 }).toEqual([false]);
  // จอโทรเต็มจอบังรายการแชทอยู่ → ย่อสายก่อนจึงแตะได้
  await p.getByTestId("call-minimize").click();
  await expect(p.getByTestId("call-mini")).toBeVisible();
  await t.tap(room).click({ timeout: 5000 });
  await t.go.click();
  await expect(p.getByTestId("row-callback-busy")).toHaveText("กำลังโทรอยู่ วางสายก่อนแล้วลองใหม่");
  expect(await t.calls()).toEqual([false]);
  const block = (method: "PUT" | "DELETE") =>
    p.evaluate(async ([id, method]) => {
      const csrf = decodeURIComponent(document.cookie.match(/__Host-eh_csrf=([^;]+)/)?.[1] ?? "");
      return (await fetch(`/chat/api/blocks/${id}`, { method, headers: { "x-csrf-token": csrf } })).status;
    }, [d.tb, method]);
  await t.nav("/chat/home");
  expect(await block("PUT")).toBeLessThan(300);
  try {
    await t.nav("/chat/home");
    await expect(p.locator(".chatrow").first()).toBeVisible();
    if (await t.row(room).count()) {
      await t.missed(room);
      await t.tap(room).click();
      await t.go.click();
      await p.waitForURL(/\/chat\/c\/dm/);
      await p.waitForTimeout(1500);
      await expect(p.getByTestId("call-ask")).toHaveCount(0);
    }
    expect(await t.calls()).toEqual([]);
  } finally {
    expect(await block("DELETE")).toBeLessThan(300);
  }
  await t.ctx.close();
});

test("#tap-callback หน้าตา: แตะได้ ≥ 44px ตรงกลางไอคอน · แถวไม่สูงขึ้น ไม่ล้น · 320/390/1280 สว่าง/มืด · ตัวหนังสือ 70/100/150%", async ({ browser, browserName }) => {
  test.setTimeout(90_000);
  const d = data().nameTap[browserName];
  for (const [width, theme, ts] of [[320, "light", "150"], [320, "dark", "100"], [390, "dark", "150"], [390, "light", "70"], [1280, "light", "100"], [1280, "dark", "150"]] as const) {
    const t = await tapPage(browser, browserName, { width, theme, ts });
    const room = await dmOf(t, d.tb);
    await t.nav("/chat/home");
    await expect(async () => {
      await t.say(room, "📞", true);
      await expect(t.row(room).getByTestId("row-kind")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    const before = (await t.row(room).boundingBox())!.height;
    await t.missed(room);
    await expect(t.tap(room)).toBeVisible();
    const r = await t.row(room).evaluate((e) => {
      const b = e.querySelector(".chatrow-call")!.getBoundingClientRect();
      const i = e.querySelector(".pv-tile")!.getBoundingClientRect();
      const w = e.getBoundingClientRect();
      return { w: b.width, h: b.height, dx: Math.abs(b.x + b.width / 2 - i.x - i.width / 2), dy: Math.abs(b.y + b.height / 2 - i.y - i.height / 2), tile: i.width, inside: b.top >= w.top - 0.5 && b.bottom <= w.bottom + 0.5, row: w.height, page: document.documentElement.scrollWidth - innerWidth };
    });
    const at = `${width} ${theme} ${ts} ${JSON.stringify(r)}`;
    expect(Math.min(r.w, r.h), at).toBeGreaterThanOrEqual(44);
    expect(Math.max(r.dx, r.dy), at).toBeLessThanOrEqual(3);
    expect([r.tile, r.inside, r.page, Math.abs(r.row - before) < 0.6], at).toEqual([24, true, 0, true]);
    await t.tap(room).click();
    const bad = await t.sheet.evaluate((e) => [...e.querySelectorAll<HTMLElement>(".card, .btn")].filter((x) => x.getBoundingClientRect().right > innerWidth + 1 || x.scrollWidth > x.clientWidth + 1 || (x.matches(".btn") && x.getBoundingClientRect().height < 43.5)).map((x) => x.textContent));
    expect(bad, at).toEqual([]);
    if (process.env.OUT) {
      await t.p.screenshot({ path: `${process.env.OUT}/s-${width}-${theme}-${ts}.png` });
      await t.p.keyboard.press("Escape");
      await expect(t.sheet).toHaveCount(0);
      await t.tap(room).hover();
      await t.p.screenshot({ path: `${process.env.OUT}/r-${width}-${theme}-${ts}.png` });
    }
    await t.ctx.close();
  }
});
