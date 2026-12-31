// #name-tap-dm (Kelvin 17:56 11 ธ.ค. "กดที่ชื่อแล้วเข้าหน้าแชทส่วนตัวเลย")
// แตะชื่อ/รูปผู้ส่งในห้องกลุ่ม/ช่อง → DM ทันที (ยังไม่มีห้อง = หน้าร่าง สร้างห้องตอนส่งข้อความแรก) · ปิดรับ DM / เด็กกับคนที่ไม่ใช่เพื่อน → โปรไฟล์ + เพิ่มเพื่อน
// กดค้าง/คลิกขวา = เมนู ดูโปรไฟล์ / โทร / @กล่าวถึง · พื้นที่แตะ ≥ 44 · ย้อนกลับ = ห้องกลุ่มตำแหน่งเดิม · 360 / 1280
// ห้อง DM ที่สร้างเป็นของบัญชี → บัญชีแยกต่อเบราว์เซอร์ (ta/tb-<browser>) และรันเรียงในไฟล์นี้
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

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
