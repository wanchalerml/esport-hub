/**
 * #call-ui (issue #212): หน้าสาย 1:1 แบบ ข "เพื่อนใส่หูฟัง" — สายจริง 2 บัญชี (Chromium · กล้อง/ไมค์จำลอง)
 * - ปุ่มกลม 64px เท่ากัน · ป้ายไม่ถูกตัด · วางสายเต็มแถว · 6 ภาษา × 320/360/390 × ใหญ่มาก + textZoom 150% · แนวนอน
 * - แผ่นเพิ่มเติม: ย้อนกลับ/Esc = ปิดแผ่น ไม่วางสาย · ปุ่มวางสายอยู่ในจอเสมอ · จบสายตอนแผ่นเปิด = ไม่มีขั้น history ค้าง
 * - ขนาดตัวหนังสือ 4 ระดับจำในเครื่อง ใช้เฉพาะหน้าสาย · ลดการเคลื่อนไหว = นิ่ง · contrast ≥ 4.5:1
 * ภาพ 360px th/en ทุกสถานะ → docs/review/call-ui
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { closeMore, openMore } from "./call-more";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-ui";
test.describe.configure({ mode: "serial" });
const room = () => `/chat/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { cuDm: string }).cuDm)}`;

/** WebView textZoom (แอป Android · arena #113): ขยายตัวอักษรทุก element โดยไม่ขยายกล่อง — วัดใหม่ทุกครั้งที่ DOM/ขนาดเปลี่ยน */
function textZoom(f: number) {
  if (f === 1) return;
  const run = () => {
    mo.disconnect();
    const els = [...document.querySelectorAll<HTMLElement>("body, body *")];
    for (const e of els) e.style.removeProperty("font-size");
    const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => e.style.setProperty("font-size", `${sizes[i] * f}px`, "important"));
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-text", "class"] });
  };
  const mo = new MutationObserver(run);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
}

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง (กล้อง/ไมค์จำลอง) + ภาพ — Chromium");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

type Opt = { path?: string; lang?: string; w?: number; h?: number; size?: number; zoom?: number; still?: boolean };
async function open(who: "cu1" | "cu2", { path = room(), lang = "th", w = 360, h = 740, size, zoom = 100, still }: Opt = {}) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"], reducedMotion: still ? "reduce" : "no-preference", hasTouch: true });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  await ctx.addInitScript((s) => {
    localStorage.setItem("mic-explained", "1");
    if (s !== null && !sessionStorage.getItem("seeded")) localStorage.setItem("call-text-size", String(s));
    sessionStorage.setItem("seeded", "1");
    // มือถือที่สลับลำโพงได้ (ปุ่มลำโพงขึ้น = 4 ปุ่มครบตามแบบ)
    (HTMLMediaElement.prototype as unknown as { setSinkId: () => Promise<void> }).setSinkId = async () => {};
    const orig = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => {
      const mk = (deviceId: string, label: string) => ({ deviceId, label, kind: "audiooutput", groupId: "", toJSON: () => ({}) }) as MediaDeviceInfo;
      return [...(await orig()).filter((d) => d.kind !== "audiooutput"), mk("spk", "Speakerphone"), mk("ear", "Headset earpiece")];
    };
  }, size ?? null);
  await ctx.addInitScript(textZoom, zoom / 100);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  if (path === room()) {
    await page.waitForSelector(".composer textarea");
    await page.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
  }
  return { ctx, page };
}
const dial = (p: Page, video = false) => p.locator(".app-top button.ibtn-accent").nth(video ? 1 : 0).click();
const inCall = (p: Page) => expect(p.getByTestId("call-timer")).toBeVisible({ timeout: 20_000 });
const hang = (p: Page) => p.locator(".call-overlay .call-btn.end").click();
const settle = (p: Page) => p.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 60)));
async function connected(a: Opt = {}, b: Opt = {}, video = false) {
  const callee = await open("cu2", b);
  const caller = await open("cu1", a);
  await dial(caller.page, video);
  await callee.page.locator(".call-overlay .call-btn.ok").click({ timeout: 15_000 });
  await inCall(caller.page);
  await inCall(callee.page);
  return { caller, callee, end: async () => (await hang(caller.page), await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 }), await caller.ctx.close(), await callee.ctx.close()) };
}

/** ปุ่ม/ป้ายที่ผิด: นอกจอ · ถูกตัด · ถูกทับ · เล็กกว่า 44 · ป้ายล้นช่อง — ว่าง = ผ่าน */
const faults = (p: Page) =>
  p.evaluate(() => {
    const out: string[] = [];
    const ui = document.querySelector<HTMLElement>(".call-ui")!;
    const W = innerWidth, H = innerHeight;
    if (document.documentElement.scrollWidth > W + 1) out.push("หน้าเลื่อนแนวนอน");
    const boxes: [string, DOMRect][] = [];
    for (const b of ui.querySelectorAll<HTMLElement>(".call-actions .call-btn")) {
      const r = b.getBoundingClientRect();
      if (!r.width) continue; // ซ่อนตอนเปิดแผ่น
      const name = b.dataset.testid ?? b.textContent ?? "";
      if (r.left < -0.5 || r.right > W + 0.5 || r.top < -0.5 || r.bottom > H + 0.5) out.push(`${name}: นอกจอ ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} / ${W}×${H}`);
      if (r.width < 44 || r.height < 44) out.push(`${name}: เล็ก ${r.width}×${r.height}`);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !b.contains(hit)) out.push(`${name}: ถูกทับโดย ${hit?.className}`);
      const t = b.querySelector<HTMLElement>(".cb-tx")!;
      const tr = t.getBoundingClientRect();
      if (t.scrollWidth > t.clientWidth + 1 || tr.right > W || tr.left < 0) out.push(`${name}: ป้ายถูกตัด "${t.textContent}" ${t.scrollWidth}>${t.clientWidth}`);
      for (const [n, o] of boxes) if (r.left < o.right - 0.5 && r.right > o.left + 0.5 && r.top < o.bottom - 0.5 && r.bottom > o.top + 0.5) out.push(`${name} ทับ ${n}`);
      boxes.push([name, r]);
    }
    if (!ui.querySelector(".call-btn.end")) out.push("ไม่มีปุ่มวางสาย");
    const main = ui.querySelector(".call-main")!.getBoundingClientRect();
    const h2 = ui.querySelector(".call-center h2")?.getBoundingClientRect();
    const bottom = ui.querySelector(".call-bottom")!.getBoundingClientRect();
    if (h2 && (h2.left < 0 || h2.right > W)) out.push("ชื่อล้น");
    // ชื่อ · เวลา · ป้ายสัญญาณ · บรรทัดสถานะ ไม่ทับกัน และชื่อเห็นเต็ม (จอตั้งที่ไม่ได้เปิดแผ่น)
    const text = [".call-quality", ".call-center h2", ".call-time", ".call-status-line"].flatMap((q) => { const e = ui.querySelector(`.call-main ${q}`); return e ? [[q, e.getBoundingClientRect()] as const] : []; });
    text.forEach(([a, x], i) => { for (const [b, y] of text.slice(i + 1)) if (x.left < y.right - 1 && x.right > y.left + 1 && x.top < y.bottom - 1 && x.bottom > y.top + 1) out.push(`${a} ทับ ${b}`); });
    if (h2 && H > W && !ui.querySelector(".call-more") && h2.bottom > main.bottom + 1) out.push(`ชื่อถูกบัง ${Math.round(h2.bottom)}>${Math.round(main.bottom)}`);
    if (main.bottom > bottom.top + 0.5) out.push("ส่วนบนทับแผงปุ่ม");
    for (const e of ui.querySelectorAll<HTMLElement>(".call-item, .call-item span, .call-more h2")) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push(`แผ่น: ${e.textContent} ล้น`);
    return out;
  });

/** contrast ข้อความทุกจุดบนพื้นทึบตัวแรก */
const lowContrast = (p: Page) =>
  p.evaluate(() => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".call-ui *")) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) || el.closest(".scene-face, .sr-only, [aria-disabled=true]") || !el.getBoundingClientRect().width) continue;
      let bg: number[] = [255, 255, 255];
      for (let e: HTMLElement | null = el; e; e = e.parentElement) {
        const c = rgb(getComputedStyle(e).backgroundColor);
        if (c.length === 3 || c[3] === 1) {
          bg = c;
          break;
        }
      }
      const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(bg)];
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (r < 4.5) out.push(`${el.className} "${el.textContent?.slice(0, 20)}" ${r.toFixed(2)}`);
    }
    return out;
  });

for (const lang of ["th", "en"]) {
  test(`ภาพ 360px ${lang}: โทรออก · สายเข้า (หน้าอื่น/ในห้อง) · คุยอยู่ · ปิดไมค์ · แผ่นเพิ่มเติม · ใหญ่มาก · วิดีโอ · จบสาย`, async () => {
    test.setTimeout(150_000);
    const shot = (p: Page, n: string) => p.screenshot({ path: `${SHOTS}/${lang}-${n}.png` });
    const home = await open("cu2", { path: "/chat/home", lang });
    await home.page.waitForTimeout(1500); // realtime ต่อแล้ว
    const caller = await open("cu1", { lang });
    await dial(caller.page);
    await expect(home.page.locator(".ring-screen")).toBeVisible({ timeout: 10_000 });
    await shot(caller.page, "1-outgoing");
    await shot(home.page, "2-ring");
    for (const p of [caller.page, home.page]) {
      expect(await faults(p)).toEqual([]);
      expect(await lowContrast(p)).toEqual([]);
    }
    await hang(caller.page);
    await expect(caller.page.getByTestId("call-ended")).toBeVisible();
    await shot(caller.page, "9-ended");
    await home.ctx.close();
    await caller.ctx.close();

    const callee = await open("cu2", { lang });
    const c = await open("cu1", { lang });
    await dial(c.page);
    await expect(callee.page.locator(".call-overlay .call-btn.ok")).toBeVisible({ timeout: 10_000 });
    await shot(callee.page, "3-incoming-in-room");
    expect(await faults(callee.page)).toEqual([]);
    await callee.page.locator(".call-overlay .call-btn.ok").click();
    await inCall(c.page);
    await expect(c.page.locator(".call-quality")).toBeVisible({ timeout: 10_000 });
    await expect(c.page.getByTestId("call-status")).toContainText("MB", { timeout: 10_000 });
    // ปุ่มตามแบบ: วงกลม 64 เท่ากัน 4 ปุ่ม แถวเดียว · วางสายเต็มแถว
    const ic = await c.page.locator(".call-btn:not(.end) .cb-ic").evaluateAll((es) => es.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height), Math.round(r.top)]));
    expect(ic).toHaveLength(4);
    expect(new Set(ic.map(String)).size, String(ic)).toBe(1);
    expect(ic[0].slice(0, 2)).toEqual([64, 64]);
    expect((await c.page.locator(".call-btn.end").boundingBox())!.width).toBeGreaterThan(300);
    await shot(c.page, "4-active");
    expect(await faults(c.page)).toEqual([]);
    expect(await lowContrast(c.page)).toEqual([]);
    await c.page.getByTestId("call-mute").click();
    await expect(c.page.getByTestId("call-mute")).toHaveAttribute("aria-pressed", "true");
    await expect(c.page.getByTestId("call-muted-note")).toBeVisible();
    await shot(c.page, "5-muted");
    await openMore(c.page);
    await settle(c.page);
    await shot(c.page, "6-more");
    expect(await faults(c.page)).toEqual([]);
    expect(await lowContrast(c.page)).toEqual([]);
    for (const n of [2, 3]) {
      await c.page.getByTestId("call-text-larger").click();
      await expect(c.page.locator(".call-overlay")).toHaveAttribute("data-text", String(n));
    }
    await settle(c.page);
    await shot(c.page, "7-more-xl");
    expect(await faults(c.page)).toEqual([]);
    await closeMore(c.page);
    await settle(c.page);
    await shot(c.page, "8-active-xl");
    expect(await faults(c.page)).toEqual([]);
    await callee.page.getByTestId("call-cam").click();
    await expect(c.page.getByTestId("call-remote")).toBeVisible({ timeout: 15_000 });
    await c.page.getByTestId("call-cam").click();
    await expect(c.page.getByTestId("call-self")).toBeVisible();
    await settle(c.page);
    await shot(c.page, "10-video");
    expect(await faults(c.page)).toEqual([]);
    await hang(c.page);
    await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
    await c.ctx.close();
    await callee.ctx.close();
  });
}

test("แผ่นเพิ่มเติม: ย้อนกลับ/Esc/ปุ่มย้อนกลับของแอป = ปิดแผ่น สายอยู่ · โฟกัสเข้า-ออก · จบสายตอนแผ่นเปิด = ไม่มีขั้นค้าง", async () => {
  const { caller, callee } = await connected();
  const p = caller.page;
  const sheet = p.getByTestId("call-more-sheet");
  await openMore(p);
  await expect(p.locator(".call-more-x")).toBeFocused();
  await expect(p.getByTestId("call-share")).toHaveAttribute("aria-pressed", "false");
  await p.goBack({ waitUntil: "commit" }).catch(() => {});
  await expect(sheet).toHaveCount(0);
  await expect(p.getByTestId("call-timer")).toBeVisible();
  await expect(p.getByTestId("call-back-note")).toHaveCount(0); // ปิดแผ่นอย่างเดียว ไม่เตือน "กำลังโทรอยู่"
  await expect(p.getByTestId("call-more")).toBeFocused();
  await p.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await openMore(p);
  expect(await p.evaluate(() => (window as unknown as { __arenaBack: () => string }).__arenaBack())).toBe("handled");
  await expect(sheet).toHaveCount(0);
  expect(await p.evaluate(() => (window as unknown as { __arenaBack: () => string }).__arenaBack())).toBe("background"); // ในสาย = พับแอป
  await expect(callee.page.getByTestId("call-timer")).toBeVisible();
  // อีกฝั่งวางตอนแผ่นเปิด → แผ่นปิด · history กลับมาขั้นของห้อง (ไม่มีขั้นของสาย/แผ่นค้าง)
  await openMore(p);
  await hang(callee.page);
  await expect(p.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => p.evaluate(() => { const s = history.state as Record<string, unknown> | null; return [s?.__arenaCall ?? null, s?.__arenaLayer ?? null]; })).toEqual([null, null]);
  await expect(p.locator(".composer textarea")).toBeVisible();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ปิดไมค์แล้ววาง → สายใหม่ไมค์เปิด ป้ายตรงกับไมค์จริง", async () => {
  const { caller, callee } = await connected();
  await caller.page.getByTestId("call-mute").click();
  await expect(caller.page.getByTestId("call-mute")).toHaveAttribute("aria-pressed", "true");
  await hang(caller.page);
  await expect(callee.page.locator(".call-overlay")).toHaveCount(0, { timeout: 10_000 });
  await dial(caller.page);
  await expect(caller.page.getByTestId("call-mute")).toHaveAttribute("aria-pressed", "false");
  await expect(caller.page.getByTestId("call-muted-note")).toHaveCount(0);
  await hang(caller.page);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ขนาดตัวหนังสือ: 4 ระดับ จำในเครื่อง · จอสายเข้าใช้ด้วย · ข้อความในห้องไม่เปลี่ยน", async () => {
  const { caller, end } = await connected();
  const p = caller.page;
  const h2 = () => p.locator(".call-center h2").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const body = () => p.locator(".composer textarea").evaluate((e) => getComputedStyle(e).fontSize);
  const [base, chat] = [await h2(), await body()];
  await openMore(p);
  await expect(p.getByTestId("call-text-name")).toHaveText("ปกติ");
  await p.getByTestId("call-text-smaller").click();
  await expect(p.getByTestId("call-text-name")).toHaveText("เล็ก");
  await expect(p.getByTestId("call-text-smaller")).toHaveAttribute("aria-disabled", "true");
  await p.getByTestId("call-text-smaller").click({ force: true }); // สุดแล้ว = อยู่ที่เดิม
  for (const n of ["ปกติ", "ใหญ่", "ใหญ่มาก", "ใหญ่มาก"]) {
    await p.getByTestId("call-text-larger").click({ force: true });
    await expect(p.getByTestId("call-text-name")).toHaveText(n);
  }
  expect(await h2()).toBeGreaterThan(base * 1.25);
  expect(await body()).toBe(chat);
  expect(await p.evaluate(() => localStorage.getItem("call-text-size"))).toBe("3");
  await end();
  const again = await open("cu1", { size: 3, path: "/chat/home" });
  await again.page.waitForTimeout(1500);
  const other = await open("cu2");
  await dial(other.page);
  await expect(again.page.locator(".ring-screen")).toHaveAttribute("data-text", "3", { timeout: 10_000 });
  await hang(other.page);
  await again.ctx.close();
  await other.ctx.close();
});

test("ลดการเคลื่อนไหว = ตัวละครนิ่ง · ปกติ = ขยับด้วย transform/opacity เท่านั้น · ปิดไมค์ = หยุดขยับ", async () => {
  const { caller, callee, end } = await connected({ still: true });
  const anims = (p: Page) =>
    p.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => (a.effect as KeyframeEffect).target?.closest(".call-ui") && a instanceof CSSAnimation)
        .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((x) => !["offset", "computedOffset", "easing", "composite"].includes(x)))),
    );
  expect(await anims(caller.page)).toEqual([]);
  const props = new Set(await anims(callee.page));
  expect(props.size).toBeGreaterThan(0);
  for (const x of props) expect(["transform", "opacity"]).toContain(x);
  await callee.page.getByTestId("call-mute").click();
  await expect.poll(() => anims(callee.page)).toEqual([]);
  await end();
});

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"]) {
  test(`ไม่ล้น ${lang}: 320/360/390 + แนวนอน × ปกติ/ใหญ่มาก × textZoom 100/150% · วางสายอยู่ในจอเสมอ`, async () => {
    test.setTimeout(180_000);
    const bad: string[] = [];
    for (const zoom of [100, 150]) {
      const { caller, callee, end } = await connected({ lang, zoom }, { lang: "th" });
      const p = caller.page;
      for (const size of [1, 3]) {
        await openMore(p);
        while (Number(await p.locator(".call-overlay").getAttribute("data-text")) < size) await p.getByTestId("call-text-larger").click();
        for (const sheet of [true, false]) {
          if (!sheet) await closeMore(p);
          for (const [w, h] of [[320, 568], [320, 640], [360, 740], [390, 844], [740, 360], [568, 320]]) {
            await p.setViewportSize({ width: w, height: h });
            await settle(p);
            for (const f of await faults(p)) bad.push(`[${w}×${h} s${size} z${zoom}${sheet ? " แผ่น" : ""}] ${f}`);
            if (process.env.CALL_UI_SHOTS && zoom === 150 && size === 3) await p.screenshot({ path: `${SHOTS}/fit-${lang}-${w}x${h}${sheet ? "-more" : ""}.png` });
          }
        }
      }
      await end();
      void callee;
    }
    expect(bad).toEqual([]);
  });
}
