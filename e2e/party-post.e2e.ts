/**
 * #party-post (issue #226): โพสต์ชวนเข้าตี้ → เพื่อนกดเข้าร่วม → คุยกันในกลุ่มได้ทันที · เต็ม/ปิดรับ · ไปด้วยกันถามวันเกิด
 * จอ 320/360/1280 × ตัวหนังสือ 100/150% × 6 ภาษา: ไม่ล้น ปุ่มแตะ ≥ 44px
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const SHOTS = "docs/review/party-post";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });

const open = async (b: Browser, who: "ph" | "pa" | "pb", br: string, path = "/chat/timeline", opt = {}) => {
  const p = await (await b.newContext({ storageState: `.e2e/state/${who}-${br}.json`, viewport: { width: 390, height: 844 }, ...opt })).newPage();
  await p.goto(path);
  return p;
};
const card = (p: Page, text: string) => p.getByTestId("post").filter({ hasText: text });
/** กดก่อนหน้าโหลดสคริปต์เสร็จ = ปุ่มยังไม่ทำงาน → กดจนฟอร์มขึ้น */
const startParty = (p: Page) =>
  expect(async () => {
    if (!(await p.getByTestId("party-form").isVisible())) await p.getByTestId("party-add").click();
    await expect(p.getByTestId("party-form")).toBeVisible({ timeout: 1000 });
  }).toPass();
async function invite(p: Page, topic: string, then?: () => Promise<void>) {
  await p.goto("/chat/timeline/new");
  await startParty(p);
  await then?.();
  await p.getByTestId("party-topic").fill(topic);
  await p.getByTestId("post-send").click();
  await expect(card(p, topic).first()).toBeVisible();
}
const say = async (p: Page, text: string) => {
  await p.locator(".composer textarea").fill(text);
  await p.locator(".composer button[type=submit]").click();
};

test("ชวน 3 คน → เพื่อน 2 คนกดเข้าร่วม → คุยกันในกลุ่มเดียวกัน · ปุ่มเป็นเปิดแชทตี้ · คนชวนปิดรับ", async ({ browser }, info) => {
  const br = info.project.name;
  const topic = `Valorant ${Date.now()}`;
  const h = await open(browser, "ph", br);
  await invite(h, topic, async () => void (await h.getByTestId("party-slots").selectOption("3")));
  await expect(card(h, topic).getByTestId("party-join")).toHaveCount(0);
  const [a, b] = [await open(browser, "pa", br), await open(browser, "pb", br)];
  await expect(card(a, topic).getByTestId("party-count")).toHaveText("1/3 คน");
  await card(a, topic).getByTestId("party-join").click();
  await a.waitForURL(/\/chat\/c\/dm/);
  await say(a, `มาแล้ว ${topic}`);
  await card(b, topic).getByTestId("party-join").click();
  await b.waitForURL(/\/chat\/c\/dm/);
  expect(b.url()).toBe(a.url());
  await expect(b.getByText(`มาแล้ว ${topic}`)).toBeVisible();
  await say(b, `รอด้วย ${topic}`);
  await expect(a.getByText(`รอด้วย ${topic}`)).toBeVisible();
  await a.goto("/chat/timeline");
  await expect(card(a, topic).getByTestId("party")).toHaveAttribute("data-state", "in");
  await h.reload();
  await expect(card(h, topic).getByTestId("party-count")).toHaveText("3/3 คน");
  await card(h, topic).getByTestId("party-close").click();
  await expect(card(h, topic).getByRole("status")).toHaveText("ปิดรับแล้ว");
  await card(h, topic).getByTestId("party-open").click();
  await expect(h.getByText(`รอด้วย ${topic}`)).toBeVisible();
});

test("เต็ม/ปิดรับระหว่างเปิดหน้าค้าง = บอกชัด กดต่อไม่ได้ · เน็ตหลุดหลังเข้าแล้วกดซ้ำ = ห้องเดิม", async ({ browser }, info) => {
  const br = info.project.name;
  const topic = `คู่เดียว ${Date.now()}`;
  const h = await open(browser, "ph", br);
  await invite(h, topic, async () => void (await h.getByTestId("party-slots").selectOption("2")));
  const [a, b] = [await open(browser, "pa", br), await open(browser, "pb", br)];
  await expect(card(b, topic).getByTestId("party-join")).toBeVisible();
  await a.route("**/chat/api/posts/*/join", async (r) => {
    await r.fetch();
    await r.abort();
  }, { times: 1 });
  await card(a, topic).getByTestId("party-join").click();
  await expect(card(a, topic).getByRole("alert")).toBeVisible();
  await card(a, topic).getByTestId("party-join").click();
  await a.waitForURL(/\/chat\/c\/dm/);
  await card(b, topic).getByTestId("party-join").click();
  await expect(card(b, topic).getByRole("status")).toHaveText("เต็มแล้ว");
  await expect(card(b, topic).getByTestId("party-join")).toHaveCount(0);
});

test("ไปด้วยกัน: ยังไม่มีวันเกิด = ถามก่อน แล้วโพสต์ได้ · เลือกเวลาเอง", async ({ browser }, info) => {
  const br = info.project.name;
  const topic = `ดูหนัง ${Date.now()}`;
  const h = await open(browser, "ph", br);
  await invite(h, topic, async () => {
    await h.getByTestId("party-meet").click();
    const sheet = h.getByTestId("age-sheet");
    const note = h.getByText("นัดเจอกันจริง");
    await expect(sheet.or(note)).toBeVisible();
    if (await sheet.isVisible()) {
      await sheet.locator("input[type=date]").fill("1996-06-06");
      await sheet.locator(".btn-primary").click();
    }
    await expect(note).toBeVisible();
    await h.getByTestId("party-later").click();
    await expect(h.getByTestId("party-at")).not.toHaveValue("");
  });
  await expect(card(await open(browser, "pa", br), topic).getByTestId("party-join")).toBeVisible();
});

test("จอ 320/360/1280 · ตัวหนังสือ 100/150% · 6 ภาษา: ไม่ล้น ปุ่มแตะ ≥ 44px", async ({ browser }, info) => {
  const br = info.project.name;
  const topic = `ชื่อเรื่องยาวมาก ${Date.now()} ${"a".repeat(26)}`;
  const h = await open(browser, "ph", br);
  await invite(h, topic);
  for (const locale of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
    await h.context().addCookies([{ name: "lang", value: locale, domain: new URL(h.url()).hostname, path: "/", secure: true, sameSite: "Lax" }]);
    for (const path of ["/chat/timeline", "/chat/timeline/new"]) {
      await h.goto(path);
      if (path.endsWith("new")) {
        await startParty(h);
        await h.getByTestId("party-later").click();
      } else await expect(card(h, topic)).toBeVisible();
      for (const width of [320, 360, 1280]) for (const font of [100, 150]) {
        await h.setViewportSize({ width, height: 740 });
        await h.evaluate((f) => (document.documentElement.style.fontSize = `${f}%`), font);
        const bad = await h.evaluate(() => {
          const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const small = [...document.querySelectorAll<HTMLElement>(".tl button, .tl a.btn, .tl-party, .tl-party-form input, .tl-party-form select")]
            .map((e) => ({ t: `${e.tagName} ${e.textContent?.trim().slice(0, 20)}`, r: e.getBoundingClientRect(), cut: /INPUT|SELECT/.test(e.tagName) ? 0 : e.scrollWidth - e.clientWidth }))
            .filter((x) => x.r.width && (x.r.height < 43.5 || x.r.width < 43.5 || x.cut > 1 || x.r.right > innerWidth + 0.5))
            .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)} cut${x.cut}`);
          // แถบเมนูล่าง: ทุกแท็บต้องอยู่ในจอ
          for (const e of document.querySelectorAll(".tabbar .tab")) if (e.getBoundingClientRect().right > innerWidth + 0.5) small.push(`tab ${e.textContent}`);
          return { over, small };
        });
        expect(bad, `${locale} ${path} ${width} ${font}%`).toEqual({ over: 0, small: [] });
      }
    }
  }
});

test("ภาพหน้าจอ", async ({ browser }, info) => {
  test.skip(info.project.name !== "chromium", "ถ่ายครั้งเดียว");
  const h = await open(browser, "ph", "chromium");
  await invite(h, "Valorant");
  await invite(h, "ดูหนังที่สยาม", async () => {
    await h.getByTestId("party-meet").click();
    await expect(h.getByText("นัดเจอกันจริง")).toBeVisible();
    await h.getByTestId("party-later").click();
    await h.getByTestId("post-body").fill("รอบค่ำ ใครว่างมาเลย");
  });
  for (const locale of ["th", "en"]) for (const scheme of ["light", "dark"] as const) {
    const o = { deviceScaleFactor: 2, colorScheme: scheme, viewport: { width: 360, height: 780 } };
    const lang = async (p: Page) => {
      await p.context().addCookies([{ name: "lang", value: locale, domain: new URL(p.url()).hostname, path: "/", secure: true, sameSite: "Lax" }]);
      await p.reload();
    };
    const a = await open(browser, "pa", "chromium", "/chat/timeline", o);
    await lang(a);
    await expect(a.getByTestId("party").first()).toBeVisible();
    await a.screenshot({ path: `${SHOTS}/feed-${locale}-${scheme}.png` });
    const c = await open(browser, "ph", "chromium", "/chat/timeline/new", o);
    await lang(c);
    await startParty(c);
    await c.getByTestId("party-meet").click();
    await c.getByTestId("party-topic").fill(locale === "th" ? "ดูหนังที่สยาม" : "Movie at Siam");
    await c.getByTestId("party-later").click();
    await c.screenshot({ path: `${SHOTS}/compose-${locale}-${scheme}.png`, fullPage: true });
  }
});
