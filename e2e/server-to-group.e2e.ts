/** #server-to-group (issue #248): แถบในห้องเซิร์ฟเวอร์เดิม → กลุ่มแชท · 2 คน = แชทส่วนตัว · ไม่ล้นจอ 6 ภาษา */
import { expect, test, type Browser, type Page } from "@playwright/test";
import * as en from "../src/i18n/locales/en";
import * as ko from "../src/i18n/locales/ko";
import * as lo from "../src/i18n/locales/lo";
import * as th from "../src/i18n/locales/th";
import * as vi from "../src/i18n/locales/vi";
import * as zh from "../src/i18n/locales/zh-Hans";
import { localSql, oldServer } from "./local-d1";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const DICTS = { th, en, "zh-Hans": zh, ko, lo, vi };
const LONG = "แก๊งเพื่อนสมัยเรียนที่ชอบไปกินข้าวด้วยกันทุกวันศุกร์สิ้นเดือน"; // ชื่อเซิร์ฟเวอร์ยาวสุด 60
let ids: Record<string, string>;
let three: { id: string; channel: string };
let two: { id: string; channel: string };
let wide: { id: string; channel: string };

test.beforeAll(() => {
  const rows = localSql<{ id: string; username: string }>("SELECT id, username FROM profiles WHERE username IN ('e2e_nok', 'e2e_ton', 'e2e_mint')")[0];
  ids = Object.fromEntries(rows.map((r) => [r.username.slice(4), r.id]));
  three = oldServer("แก๊งข้าวเย็น", "th", ids.nok, [ids.ton, ids.mint]);
  two = oldServer("สองคน", "th", ids.nok, [ids.ton]);
  wide = oldServer(LONG.slice(0, 60), "th", ids.nok, [ids.ton, ids.mint]);
});

const open = async (b: Browser, state: string, width = 390, lang = "th") => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 844 }, storageState: `${STATE}/${state}.json` });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return { ctx, page: await ctx.newPage() };
};
const room = (r: { channel: string }) => `${BASE}/chat/c/${encodeURIComponent(r.channel)}`;
const ready = (p: Page) => expect(p.locator(".composer textarea")).toBeVisible();

test("เจ้าของเปลี่ยนเป็นกลุ่ม: ยกเลิกได้ · ยืนยัน 1 ครั้ง → กลุ่มใหม่ชื่อเดิม · สมาชิกไม่เห็นปุ่ม ก่อน/หลังได้ลิงก์ · ห้องเดิมยังส่งได้", async ({ browser }) => {
  const ton = await open(browser, "ton");
  await ton.page.goto(room(three));
  await ready(ton.page);
  await expect(ton.page.getByTestId("to-group")).toHaveCount(0);

  const { ctx, page } = await open(browser, "nok");
  await page.goto(room(three));
  await page.getByTestId("to-group-btn").click();
  const sheet = page.getByTestId("to-group-sheet");
  for (const s of ["แก๊งข้าวเย็น", "ข้อความเก่าไม่ย้ายไป ยังอ่านได้ในห้องเดิม", "จะเหลือกลุ่มเดียว"]) await expect(sheet).toContainText(s);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.getByTestId("to-group-btn").click();
  await page.getByTestId("to-group-confirm").click();
  await page.waitForURL(/\/c\/dm(:|%3A)/);
  await expect(page.locator(".app-top").first()).toContainText("แก๊งข้าวเย็น");
  const group = decodeURIComponent(new URL(page.url()).pathname);
  await ctx.close();

  await ton.page.reload();
  await expect(ton.page.getByTestId("to-group-btn")).toHaveCount(0);
  const text = `ยังอยู่ ${Date.now()}`;
  await ready(ton.page);
  await ton.page.locator(".composer textarea").fill(text);
  await ton.page.locator(".composer form button[type=submit]").click();
  await expect(ton.page.locator(".bubble", { hasText: text })).toHaveCount(1);
  await ton.page.getByTestId("to-group-open").click();
  await expect.poll(() => decodeURIComponent(new URL(ton.page.url()).pathname)).toBe(group);
  await ton.ctx.close();
});

test("เหลือ 2 คน: ปุ่มเปิดแชทส่วนตัวกับอีกคน", async ({ browser }) => {
  const { ctx, page } = await open(browser, "nok");
  await page.goto(room(two));
  await expect(page.getByTestId("to-group-btn")).toHaveText(/เปิดแชทส่วนตัว/);
  await page.getByTestId("to-group-btn").click();
  await page.waitForURL(/\/c\/dm(:|%3A)/);
  const id = decodeURIComponent(new URL(page.url()).pathname).split("dm:")[1];
  expect(localSql<{ pair_key: string }>(`SELECT pair_key FROM dm_threads WHERE id = '${id}'`)[0][0].pair_key).toBe([ids.nok, ids.ton].sort().join(":"));
  await ctx.close();
});

for (const [l, d] of Object.entries(DICTS))
  test(`แถบ แผ่นยืนยัน และข้อความเปลี่ยนไม่ได้ ${l}: 320–1280 · ตัวหนังสือ 100/200% ไม่ล้น ปุ่ม ≥ 44px`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, page } = await open(browser, "nok", 390, l);
    await page.route("**/to-group", (r) => r.fulfill({ status: 403, contentType: "application/json", body: '{"error":"to_group_blocked"}' }));
    const sizes = async (sel: string, what: string) => {
      for (const width of [320, 360, 390, 768, 1024, 1280]) for (const font of [100, 200]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate((x) => (document.documentElement.style.fontSize = `${x}%`), font);
        const bad = await page.locator(sel).evaluate((box) => {
          const b = box.getBoundingClientRect();
          const out = [...box.querySelectorAll("a, button, span, li, p, strong")].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.left < b.left - 0.5 || r.right > b.right + 0.5 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline" || (e.matches("a, button") && r.height < 43.99);
          });
          return [...out.map((e) => `${e.tagName} ${e.textContent}`), ...(b.right > innerWidth + 0.5 ? ["กล่องล้นจอ"] : []), ...(document.documentElement.scrollWidth > innerWidth ? ["หน้าล้น"] : [])];
        });
        expect(bad, `${l} ${what} ${width} ${font}%`).toEqual([]);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    };
    await page.goto(room(wide));
    await expect(page.getByTestId("to-group")).toContainText(d.u.toGroup.offer);
    await ready(page);
    await sizes("[data-testid=to-group]", "แถบ");
    await page.getByTestId("to-group-btn").click();
    await sizes("[data-testid=to-group-sheet]", "แผ่นยืนยัน");
    await page.getByTestId("to-group-confirm").click();
    await expect(page.getByTestId("to-group-sheet").getByRole("alert")).toHaveText(d.u.toGroup.blocked);
    await expect(page.getByTestId("to-group-manual")).toHaveAttribute("href", /\/new\/group$/);
    await sizes("[data-testid=to-group-sheet]", "เปลี่ยนไม่ได้");
    await ctx.close();
  });
