/**
 * #chat-text-size (Kelvin 27 ธ.ค. 00:27 "ให้ตัวหนังสือและขนาดคมชัดเหมือนในตัวอย่าง")
 * ขนาดที่ 100%: รายการแชท ชื่อ 17 · บรรทัดรอง 15 · เวลา 13 · รูป 48 · ในห้อง ข้อความ 17 · ชื่อ/เวลา 13 · ข้อความอื่น ≥ 13 (ยกเว้นตัวเลขใน badge)
 * บรรทัดรอง = สีทึบ contrast ≥ 4.5:1 (ไม่ใช้ opacity) · สระไทย/ลาวไม่โดนตัด
 * เมนูขนาด 90–150% อยู่ฝั่งแอป Android (WebView textZoom) → จำลอง textZoom: ทุก element ใช้ขนาดตัวอักษรเดิม × factor (ไม่ขยาย layout)
 * ทุกหน้าที่ 360px 150% ไม่ล้นแนวนอน · ปุ่มรับ/วางสายไม่โดนบัง · ภาพ → docs/review/chat-text-size (TZ_LABEL=before|after)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { darkTheme } from "./theme";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/chat-text-size";
const LABEL = process.env.TZ_LABEL ?? "after";
const ZOOMS = [100, 130, 150] as const;
test.describe.configure({ mode: "serial" });
const tzDm = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { tzDm: string }).tzDm;

/** WebView textZoom: ขยายขนาดตัวอักษรที่คำนวณได้ของทุก element (px ด้วย) โดยไม่ขยายกล่อง/รูป · element ใหม่ (React) ก็ขยาย */
function textZoom(f: number) {
  if (f === 1) return;
  const orig = new WeakMap<Element, number>();
  const apply = (els: Element[]) => {
    const sizes = els.map((el) => {
      const own = parseFloat(getComputedStyle(el).fontSize);
      const p = el.parentElement;
      // ขนาดที่สืบทอดจาก parent ที่ขยายแล้ว = ใช้ขนาดเดิมของ parent (ไม่ขยายซ้ำ)
      if (p && orig.has(p) && Math.abs(own - parseFloat(getComputedStyle(p).fontSize)) < 0.01) return orig.get(p)!;
      return own;
    });
    els.forEach((el, i) => {
      orig.set(el, sizes[i]);
      (el as HTMLElement).style.setProperty("font-size", `${sizes[i] * f}px`, "important");
    });
  };
  const all = (root: Element) => [root, ...root.querySelectorAll("*")].filter((el) => !orig.has(el));
  const start = () => {
    apply(all(document.documentElement));
    new MutationObserver((ms) => {
      const add: Element[] = [];
      for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element) add.push(...all(n));
      if (add.length) apply(add);
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

let fake: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ภาพ + สายจริง (ไมค์จำลอง) — Chromium");
  fake = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => fake?.close());

async function open(who: "tz1" | "tz2", path: string, zoom: number, dark = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await fake.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 360, height: 740 }, storageState: `${STATE}/${who}.json`, permissions: ["microphone"] });
  if (dark) await darkTheme(ctx);
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript(textZoom, zoom / 100);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
/** ข้อความล่าสุดของห้องถูกเขียนลง D1 แบบหน่วง (alarm ~30 วิ) → รอให้แถว DM มีบรรทัดรองจริงก่อน (reload ทีละครั้ง ≤ 60 วิ) */
async function withPreview(p: Page) {
  await expect
    .poll(
      async () => {
        const t = (await p.locator(".chatrow[data-kind=dm] .preview").first().textContent().catch(() => "")) ?? "";
        if (!t.trim()) await p.reload();
        return t.trim().length;
      },
      { timeout: 60_000, intervals: [3000] },
    )
    .toBeGreaterThan(0);
}
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

/** ข้อความที่มองเห็นทุกจุดในหน้า: ขนาด ≥ 13px (ยกเว้นตัวเลขใน badge) */
const smallText = (p: Page) =>
  p.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const BADGE = ".tab-count, .unread-count";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent?.trim();
      const el = n.parentElement;
      if (!t || !el) continue;
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (b.width === 0 || b.height === 0 || s.visibility === "hidden" || s.display === "none" || el.closest("[aria-hidden=true]:not(.avatar-letter)")) continue;
      if (el.closest(BADGE) && /^[\d+]+$/.test(t)) continue;
      const px = parseFloat(s.fontSize);
      if (px < 13) out.push(`${px}px ${el.className || el.tagName} "${t.slice(0, 20)}"`);
    }
    return out;
  });

/** contrast จริงของสีตัวอักษรบนพื้นหลังที่ทึบตัวแรก · opacity ทุกชั้นต้อง = 1 */
const ink = (p: Page, sel: string) =>
  p.locator(sel).first().evaluate((el) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let op = 1;
    for (let e: Element | null = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    let bg = "";
    for (let e: Element | null = el; e && !bg; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      const a = rgb(c);
      if (a.length >= 3 && (a.length === 3 || a[3] === 1)) bg = c;
    }
    const fg = rgb(getComputedStyle(el).color);
    const l1 = lum(fg);
    const l2 = lum(rgb(bg || getComputedStyle(document.body).backgroundColor));
    return { contrast: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), opacity: op, alpha: fg.length === 4 ? fg[3] : 1 };
  });

/** สระบน/ล่างไม่โดนตัด: กล่องที่ตัดข้อความ (overflow hidden) ต้องสูงพอ (scrollHeight ≤ clientHeight) */
const clipped = (p: Page, sel: string) =>
  p.locator(sel).evaluateAll((els) => els.filter((e) => getComputedStyle(e).overflowY !== "visible" && e.scrollHeight > e.clientHeight + 1).map((e) => `${e.className} "${e.textContent?.slice(0, 20)}"`));

test("ภาพก่อน/หลัง: รายการแชท + ในห้อง 360px 100/130/150% ไทย · ไม่ล้นแนวนอน", async () => {
  for (const z of ZOOMS) {
    const l = await open("tz1", "/home", z);
    await expect(l.page.locator(".chatrow").first()).toBeVisible();
    await withPreview(l.page);
    await l.page.waitForLoadState("networkidle");
    await l.page.screenshot({ path: `${SHOTS}/${LABEL}-list-360-${z}.png` });
    expect(await noHScroll(l.page), `รายการแชท ${z}% ล้นแนวนอน`).toBe(true);
    await l.ctx.close();
    const r = await open("tz1", `/c/${encodeURIComponent(tzDm())}`, z);
    await r.page.waitForSelector(".composer textarea");
    await expect(r.page.locator(".msg .bubble").first()).toBeVisible();
    await r.page.waitForLoadState("networkidle");
    await r.page.screenshot({ path: `${SHOTS}/${LABEL}-room-360-${z}.png` });
    expect(await noHScroll(r.page), `ในห้อง ${z}% ล้นแนวนอน`).toBe(true);
    await r.ctx.close();
  }
});

test("ขนาดที่ 100%: รายการ ชื่อ 17 · รอง 15 · เวลา 13 · รูป 48 · ห้อง ข้อความ 17 · ชื่อ/เวลา 13 · ทุกข้อความ ≥ 13 · บรรทัดรองสีทึบ ≥ 4.5:1 สว่าง/มืด", async () => {
  test.skip(LABEL === "before", "ภาพก่อนแก้เท่านั้น");
  for (const dark of [false, true]) {
    const l = await open("tz1", "/home", 100, dark);
    await expect(l.page.locator(".chatrow").first()).toBeVisible();
    await withPreview(l.page);
    const row = l.page.locator(".chatrow[data-kind=dm]").first();
    const sz = (sel: string) => row.locator(sel).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(await sz(".title")).toBe(17);
    expect(await sz(".preview")).toBe(15);
    expect(await sz(".time")).toBe(13);
    const av = await row.locator(".avatar-letter, img").first().boundingBox();
    expect(Math.round(av!.width)).toBe(48);
    expect(await smallText(l.page)).toEqual([]);
    for (const sel of [".chatrow .preview", ".chatrow .time:not(.unread)"]) {
      const c = await ink(l.page, sel);
      expect(c.opacity, `${sel} ไม่ใช้ opacity`).toBe(1);
      expect(c.alpha, `${sel} สีทึบ`).toBe(1);
      expect(c.contrast, `${sel} ${dark ? "มืด" : "สว่าง"}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await clipped(l.page, ".chatrow .title, .chatrow .preview")).toEqual([]);
    await l.ctx.close();

    const r = await open("tz1", `/c/${encodeURIComponent(tzDm())}`, 100, dark);
    await r.page.waitForSelector(".composer textarea");
    const other = r.page.locator(".msg:not(.mine)").first();
    await expect(other).toBeVisible();
    expect(await r.page.locator(".msg .text").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBe(17);
    for (const sel of [".msg .stamp", ".msg .meta"]) {
      const n = r.page.locator(sel).first();
      if (await n.count()) expect(await n.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), sel).toBe(13);
    }
    expect(await smallText(r.page)).toEqual([]);
    const st = await ink(r.page, ".msg:not(.mine) .stamp");
    expect(st.opacity).toBe(1);
    expect(st.contrast).toBeGreaterThanOrEqual(4.5);
    expect(await clipped(r.page, ".msg .text, .app-title")).toEqual([]);
    await r.ctx.close();
  }
});

test("หน้าอื่น 360px 150%: ไม่ล้นแนวนอน · ข้อความ ≥ 13px ที่ 100%", async () => {
  test.skip(LABEL === "before", "ภาพก่อนแก้เท่านั้น");
  for (const path of ["/friends", "/friends/add", "/settings", "/settings/privacy", "/settings/notifications", "/timeline", "/new", "/help"]) {
    for (const z of [100, 150]) {
      const s = await open("tz1", path, z);
      await s.page.waitForLoadState("networkidle");
      expect(await noHScroll(s.page), `${path} ${z}%`).toBe(true);
      if (z === 100) expect(await smallText(s.page), path).toEqual([]);
      await s.ctx.close();
    }
  }
});

test("สายเข้า 360px 150%: ปุ่มรับ/ปฏิเสธ/วางสาย อยู่ในจอ ไม่โดนบัง ≥ 44px", async () => {
  test.skip(LABEL === "before", "ภาพก่อนแก้เท่านั้น");
  const callee = await open("tz2", "/home", 150);
  await callee.page.waitForTimeout(1500); // realtime ต่อแล้ว
  const caller = await open("tz1", `/c/${encodeURIComponent(tzDm())}`, 150);
  await caller.page.waitForSelector(".composer textarea");
  await caller.page.locator(".app-top button.ibtn-accent").first().click(); // โทรเสียง
  const ring = callee.page.locator(".ring-screen");
  await expect(ring).toBeVisible({ timeout: 10_000 });
  const free = (p: Page, sel: string) =>
    p.locator(sel).evaluateAll((bs) =>
      bs.map((b) => {
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { ok: !!top && (top === b || b.contains(top)), l: r.left, r: r.right, b: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
      }),
    );
  for (const [p, sel] of [[callee.page, ".ring-screen .call-actions button"], [caller.page, ".call-overlay .call-actions button"]] as const) {
    const bs = await free(p, sel);
    expect(bs.length).toBeGreaterThan(0);
    for (const b of bs) {
      expect(b.ok, `${sel} โดนบัง`).toBe(true);
      expect(b.l).toBeGreaterThanOrEqual(0);
      expect(b.r).toBeLessThanOrEqual(b.vw);
      expect(b.b).toBeLessThanOrEqual(b.vh);
      expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(44);
    }
    expect(await noHScroll(p)).toBe(true);
  }
  await callee.page.screenshot({ path: `${SHOTS}/${LABEL}-ring-360-150.png` });
  await caller.page.screenshot({ path: `${SHOTS}/${LABEL}-calling-360-150.png` });
  await caller.page.locator(".call-btn.end").click();
  await expect(callee.page.locator(".ring-screen")).toHaveCount(0, { timeout: 10_000 });
  await caller.ctx.close();
  await callee.ctx.close();
});
