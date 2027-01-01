/**
 * #stt-spoken-lang (issue #232): เมนูอังกฤษแต่พิมพ์/พูดไทย → ถอดเป็นไทย · "ภาษาไม่ตรง?" → ถอดใหม่ เพื่อนที่เปิดคำถอดอยู่เห็นทันที
 * แก้คำเองไว้ = ถามก่อนทับ · ตั้งค่าภาษาพูด · 6 ภาษา 320/360/1280 × 100/150% → docs/review/speech-lang/ (ไม่ track)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/speech-lang";
const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"];
const CLIP = [...readFileSync("e2e/fixtures/voice/aac.m4a")];
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });
test.skip(({ browserName }) => browserName === "firefox", "หน้าจอเดียวกับ Chromium/WebKit · คู่บัญชีละเบราว์เซอร์");

type Br = "chromium" | "webkit";
const room = (br: string) => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { slDm: Record<Br, string> }).slDm[br as Br];
async function open(b: Browser, br: string, n: 1 | 2, lang: string, path = `/chat/c/${encodeURIComponent(room(br))}`, extra = {}) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 780 }, storageState: `${STATE}/sl${br[0]}${n}.json`, ...extra });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  const p = await ctx.newPage();
  await p.goto(path);
  return p;
}
/** fetch จากหน้า (cookie + csrf ของบัญชีนั้น) */
const api = <T>(p: Page, method: string, path: string, body?: unknown) =>
  p.evaluate(
    async ([method, path, body]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path as string, { method: method as string, headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" }, body: body === undefined ? undefined : JSON.stringify(body) });
      return (await r.json()) as unknown;
    },
    [method, path, body] as const,
  ) as Promise<T>;
/** ส่งข้อความเสียงผ่าน API ชุดเดียวกับแอป → ฟองข้อความนั้นในหน้า */
async function voice(p: Page, br: string) {
  const id = await p.evaluate(
    async ([room, bytes]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const h = { "x-csrf-token": m ? decodeURIComponent(m[1]) : "" };
      const f = (await (await fetch(`/chat/api/files?room=${encodeURIComponent(room as string)}&voice=1&dur=3000&wave=AQIDBAU`, { method: "POST", headers: { ...h, "Content-Type": "application/octet-stream" }, body: new Uint8Array(bytes as number[]) })).json()) as { key: string };
      const r = await fetch(`/chat/api/rooms/${encodeURIComponent(room as string)}/messages`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ attachments: [f.key], nonce: crypto.randomUUID() }) });
      return ((await r.json()) as { id: string }).id;
    },
    [room(br), CLIP] as const,
  );
  return id;
}
const bubble = (p: Page, id: string) => p.locator(`.msg[data-mid="${id}"] .voice-bubble`);
const show = (p: Page, id: string) => bubble(p, id).locator(".voice-text > button.tr-link").click();
const text = (p: Page, id: string) => bubble(p, id).getByTestId("voice-transcript");
const reset = (p: Page) => api(p, "PUT", "/chat/api/me/speech-lang", { lang: null });

test("เมนูอังกฤษ พิมพ์ไทย → ถอดเป็นไทย · ภาษาไม่ตรง → ลาว: เพื่อนเห็นทันที · จำไว้ · แก้คำเองแล้ว = ถามก่อนทับ", async ({ browser }, info) => {
  const br = info.project.name;
  const a = await open(browser, br, 1, "en");
  const b = await open(browser, br, 2, "th");
  await reset(a);
  await api(a, "PUT", "/chat/api/me/locale", { locale: "en" });
  await api(a, "POST", `/chat/api/rooms/${encodeURIComponent(room(br))}/messages`, { content: "คืนนี้เล่นกันไหมเพื่อน", nonce: crypto.randomUUID() });
  const id = await voice(a, br);
  await show(b, id);
  await expect(text(b, id)).toContainText("lang=th");
  await expect(bubble(b, id).getByTestId("voice-lang")).toHaveCount(0); // เพื่อนเปลี่ยนภาษาให้ไม่ได้
  await show(a, id);
  await expect(text(a, id)).toContainText("lang=th");
  await bubble(a, id).getByTestId("voice-lang").click();
  await expect(bubble(a, id).getByTestId("voice-lang-th")).toBeDisabled();
  await text(a, id).click(); // #links-tap-outside: แตะนอกรายการภาษา = ปิด
  await expect(bubble(a, id).getByTestId("voice-lang-th")).toHaveCount(0);
  await bubble(a, id).getByTestId("voice-lang").click();
  await bubble(a, id).getByTestId("voice-lang-lo").click();
  await expect(text(a, id)).toContainText("lang=lo");
  await expect(bubble(a, id)).toContainText("Next time we'll use");
  await expect(text(b, id)).toContainText("lang=lo"); // ไม่ต้องโหลดหน้าใหม่
  const next = await voice(a, br);
  await show(a, next);
  await expect(text(a, next)).toContainText("lang=lo");
  // แก้คำเองไว้แล้วเปลี่ยนภาษา
  await bubble(a, next).getByTestId("voice-fix").click();
  await bubble(a, next).getByTestId("voice-fix-input").fill("my own words");
  await bubble(a, next).getByTestId("voice-fix-save").click();
  await expect(text(a, next)).toContainText("my own words");
  await bubble(a, next).getByTestId("voice-lang").click();
  await bubble(a, next).getByTestId("voice-lang-th").click();
  const ask = bubble(a, next).getByTestId("voice-lang-ask");
  await expect(ask).toBeVisible();
  await expect(text(a, next)).toContainText("my own words");
  await ask.locator("button").first().click();
  await expect(text(a, next)).toContainText("lang=th");
  await reset(a);
});

test("ตั้งค่า › ภาษา: เลือกภาษาที่พูด → จำข้ามการโหลด · กลับเป็นอัตโนมัติได้", async ({ browser }, info) => {
  const br = info.project.name;
  const p = await open(browser, br, 1, "th", "/chat/settings/language");
  await reset(p);
  await p.reload();
  const sel = p.getByTestId("speech-lang");
  await expect(sel).toHaveValue("");
  for (const v of ["lo", ""]) {
    await expect(async () => {
      const saved = p.waitForResponse((r) => r.url().endsWith("/api/me/speech-lang") && r.request().method() === "PUT", { timeout: 2000 });
      await sel.selectOption(v === "lo" ? "vi" : "ko"); // ก่อน hydrate = ไม่ยิงคำขอ → ลองใหม่
      expect((await saved).ok()).toBe(true);
    }).toPass();
    const saved = p.waitForResponse((r) => r.url().endsWith("/api/me/speech-lang") && r.request().method() === "PUT");
    await sel.selectOption(v);
    expect((await saved).ok()).toBe(true);
    await p.reload();
    await expect(sel).toHaveValue(v);
  }
});

test("6 ภาษา 320/360/1280 × 100/150%: ไม่ล้น ปุ่มแตะ ≥ 44px", async ({ browser }, info) => {
  const br = info.project.name;
  const seed = await open(browser, br, 1, "th");
  const id = await voice(seed, br);
  for (const lang of LANGS) {
    const p = await open(browser, br, 1, lang, undefined, { deviceScaleFactor: 2 });
    await api(p, "PUT", "/chat/api/me/locale", { locale: lang });
    await show(p, id);
    if (lang === "th") {
      await bubble(p, id).getByTestId("voice-fix").click();
      await bubble(p, id).getByTestId("voice-fix-input").fill("ไปกินข้าวกัน");
      await bubble(p, id).getByTestId("voice-fix-save").click();
    }
    await bubble(p, id).getByTestId("voice-lang").click();
    await bubble(p, id).locator(".voice-lang-row button:enabled").first().click(); // แก้คำไว้ = ขึ้นคำถามก่อนทับ (ไม่ถอดจริง)
    await expect(bubble(p, id).getByTestId("voice-lang-ask")).toBeVisible();
    const s = await open(browser, br, 1, lang, "/chat/settings/language", { deviceScaleFactor: 2 });
    await expect(s.getByTestId("speech-lang")).toBeVisible();
    for (const [name, page, sel] of [["clip", p, ".voice-lang button"], ["settings", s, "[data-testid=speech-lang]"]] as const)
      for (const width of [320, 360, 1280]) for (const font of [100, 150]) {
        await page.setViewportSize({ width, height: 780 });
        await page.evaluate((f) => (document.documentElement.style.fontSize = `${f}%`), font);
        const bad = await page.evaluate((sel) => {
          const small = [...document.querySelectorAll<HTMLElement>(sel)]
            .map((e) => ({ t: e.textContent?.trim().slice(0, 16), r: e.getBoundingClientRect(), cut: e.tagName === "SELECT" ? 0 : e.scrollWidth - e.clientWidth }))
            .filter((x) => x.r.width && (x.r.height < 43.5 || x.r.width < 43.5 || x.cut > 1 || x.r.right > innerWidth + 0.5))
            .map((x) => `${x.t} ${Math.round(x.r.width)}x${Math.round(x.r.height)} cut${x.cut}`);
          return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
        }, sel);
        expect(bad, `${name} ${lang} ${width} ${font}%`).toEqual({ over: 0, small: [] });
        if (br === "chromium" && font === 100 && width !== 320 && ["th", "en"].includes(lang)) {
          await page.locator(name === "clip" ? `.msg[data-mid="${id}"] .voice-lang` : "[data-testid=speech-lang]").scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${SHOTS}/${name}-${lang}-${width}.png` });
        }
      }
    await p.context().close();
    await s.context().close();
  }
  await reset(seed);
});
