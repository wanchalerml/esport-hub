/**
 * #chat-room-fit (esport-hub issue #192 PR B · Kelvin 27 ธ.ค.) — ในห้องบนจอแคบ (วัดจริงที่ 344px 130%)
 * 1) ช่องพิมพ์: placeholder อ่านได้ครบบรรทัดเดียว (ไม่พอ = ปุ่มใช้บ่อยเข้าเมนู + · ยังไม่พอ = placeholder สั้น)
 * 2) หัวห้อง: ชื่อมาก่อน · สถานะสั้น · ไม่พอ = ปุ่มวิดีโอเข้าเมนู …
 * 3) การ์ดสาย: ไอคอนอยู่บรรทัดเดียวกับบรรทัดแรกของข้อความ
 * วัด 320/344/360 × 100/130/150% × 6 ภาษา · ไม่ล้นแนวนอน · ปุ่ม ≥ 44 อยู่ในจอ
 * textZoom จำลองแบบ WebView (ตัวอักษร × factor ไม่ขยายกล่อง) — ชุดเดียวกับ e2e/chat-text-size
 * ภาพ → docs/review/chat-room-fit (FIT_LABEL=before|after)
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/chat-room-fit";
const LABEL = process.env.FIT_LABEL ?? "after";
const LOCALES = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;
const ZOOMS = [100, 130, 150] as const;
const WIDTHS = [320, 344, 360] as const;
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { fitDm: string; fitChannel: string };
const path = (room: string) => `/chat/c/${encodeURIComponent(room)}`;

/** WebView textZoom: ขยายขนาดตัวอักษรที่คำนวณได้ของทุก element (px ด้วย) โดยไม่ขยายกล่อง/รูป · element ใหม่ (React) ก็ขยาย */
function textZoom(f: number) {
  if (f === 1) return;
  const orig = new WeakMap<Element, number>();
  const apply = (els: Element[]) => {
    const sizes = els.map((el) => {
      const own = parseFloat(getComputedStyle(el).fontSize);
      const p = el.parentElement;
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
  test.skip(browserName !== "chromium", "สายจริง (ไมค์จำลอง) + วัด 162 แบบ — Chromium");
  fake = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => fake?.close());

async function open(who: "fit1" | "fit2", room: string, locale: string, zoom: number, width = 344): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await fake.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 740 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(textZoom, zoom / 100);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path(room)}`);
  await page.waitForSelector(".composer textarea");
  return { ctx, page };
}

type Fit = {
  overflow: number;
  small: string[];
  placeholder: { need: number; have: number; text: string };
  quick: number;
  title: { name: string; shown: number; full: number };
  card: { icon: number; line: number } | null;
};

/** วัดในหน้า: ล้นแนวนอน · ปุ่มเล็ก/หลุดจอ · placeholder พอไหม · ชื่อห้องแสดงได้แค่ไหน · ไอคอนการ์ดสายเทียบบรรทัดแรก */
function measure(): Fit {
  const vw = innerWidth;
  const small: string[] = [];
  for (const b of document.querySelectorAll<HTMLElement>(".app-top button, .app-top a:not(.room-name), .composer form button, .call-card button")) {
    const r = b.getBoundingClientRect();
    if (!r.width || getComputedStyle(b).visibility === "hidden") continue;
    if (r.width < 43.5 || r.height < 43.5 || r.left < -0.5 || r.right > vw + 0.5) small.push(`${b.getAttribute("aria-label") ?? b.textContent?.trim()}:${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)}`);
  }
  const ta = document.querySelector<HTMLTextAreaElement>(".composer textarea")!;
  const cs = getComputedStyle(ta);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const have = ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const quick = [...document.querySelectorAll<HTMLElement>(".composer form .quick-btn")].filter((b) => b.getBoundingClientRect().width > 0).length;
  const name = document.querySelector<HTMLElement>(".app-top .app-title .room-name")!;
  const nameText = name.textContent?.trim() ?? "";
  const nb = name.getBoundingClientRect();
  const tb = name.closest(".app-title")!.getBoundingClientRect();
  const ctx2 = document.createElement("canvas").getContext("2d")!;
  const ns = getComputedStyle(name);
  ctx2.font = `${ns.fontStyle} ${ns.fontWeight} ${ns.fontSize} ${ns.fontFamily}`;
  let card: Fit["card"] = null;
  const c = [...document.querySelectorAll<HTMLElement>(".call-card")].pop();
  if (c) {
    const icon = c.querySelector("svg")!.getBoundingClientRect();
    const text = c.querySelector<HTMLElement>(".grow")!;
    const rg = document.createRange();
    rg.selectNodeContents(text);
    const first = rg.getClientRects()[0];
    card = { icon: icon.top + icon.height / 2, line: first.top + first.height / 2 };
  }
  return {
    overflow: document.documentElement.scrollWidth - vw,
    small,
    // คำใน placeholder ต้องอ่านครบ (ไม่นับ … ท้ายประโยค · #195 ทาง ก)
    placeholder: { need: Math.ceil(ctx.measureText(ta.placeholder.replace(/\s*(?:…|\.\.\.)\s*$/u, "")).width), have: Math.floor(have), text: ta.placeholder },
    quick,
    title: { name: nameText, shown: Math.round(Math.min(nb.right, tb.right) - Math.max(nb.left, tb.left)), full: Math.round(ctx2.measureText(nameText).width) },
    card,
  };
}

test("เตรียมการ์ดสาย: fit1 โทรวิดีโอ → fit2 ปฏิเสธ = การ์ดในห้อง", async () => {
  test.setTimeout(90_000);
  const { fitDm } = data();
  const callee = await open("fit2", fitDm, "en", 100, 800);
  const caller = await open("fit1", fitDm, "en", 100, 800);
  await expect(caller.page.locator(".peer-status")).toBeVisible({ timeout: 15_000 });
  // ชื่อยาว = ปุ่มวิดีโออยู่ในเมนู … (คอลัมน์แชทกว้างสุด 480px)
  if (await caller.page.getByTestId("hdr-video").count()) await caller.page.getByTestId("hdr-video").click();
  else {
    await caller.page.locator(".app-top .menu > button").click();
    await caller.page.getByTestId("menu-video").click();
  }
  await expect(callee.page.locator(".call-overlay")).toBeVisible({ timeout: 15_000 });
  await callee.page.getByRole("button", { name: "Decline" }).click();
  await expect(caller.page.locator(".call-card")).toHaveCount(1);
  await caller.ctx.close();
  await callee.ctx.close();
});

test("#195 ทาง ก: 384px en 100% = ปุ่มสติกเกอร์+กล้องยังอยู่ข้างช่องพิมพ์ · 344px 130% = คำใน placeholder อ่านครบบรรทัดเดียว", async () => {
  test.setTimeout(120_000);
  for (const room of [data().fitDm, data().fitChannel]) {
    const { ctx, page } = await open("fit1", room, "en", 100, 384);
    await page.waitForTimeout(300);
    const form = page.locator(".composer form");
    await expect(form).toHaveAttribute("data-fit", "full");
    const ta = (await page.locator(".composer textarea").boundingBox())!;
    for (const q of ["quick-sticker", "attach-btn"]) {
      const b = page.getByTestId(q);
      await expect(b, `${room} ${q}`).toBeVisible();
      const r = (await b.boundingBox())!;
      // ข้างช่องพิมพ์ = แถวเดียวกัน (กลางปุ่มอยู่ในช่วงสูงของช่องพิมพ์) และอยู่ทางซ้ายของช่อง
      expect(r.y + r.height / 2).toBeGreaterThan(ta.y);
      expect(r.y + r.height / 2).toBeLessThan(ta.y + ta.height);
      expect(r.x + r.width).toBeLessThanOrEqual(ta.x + 1);
    }
    const m = await page.evaluate(measure);
    expect(m.placeholder.need, `384 en: "${m.placeholder.text}"`).toBeLessThanOrEqual(m.placeholder.have + 1);
    await ctx.close();
    const z = await open("fit1", room, "en", 130, 344);
    await z.page.waitForTimeout(300);
    const m2 = await z.page.evaluate(measure);
    expect(m2.placeholder.need, `344 130%: "${m2.placeholder.text}" ต้อง ${m2.placeholder.need}px มี ${m2.placeholder.have}px`).toBeLessThanOrEqual(m2.placeholder.have + 1);
    // บรรทัดเดียว: ช่องพิมพ์ยังสูงเท่าบรรทัดเดียว (ไม่ขึ้นบรรทัดใหม่เพราะ placeholder)
    const lines = await z.page.locator(".composer textarea").evaluate((el) => Math.round((el.scrollHeight - parseFloat(getComputedStyle(el).paddingTop) - parseFloat(getComputedStyle(el).paddingBottom)) / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(1);
    await z.ctx.close();
  }
});

for (const [kind, who] of [["dm", "fit1"], ["dm-callee", "fit2"], ["channel", "fit1"]] as const) {
  test(`${kind}: 3 จอ × 3 ขนาด × 6 ภาษา · ไม่ล้น · ปุ่ม ≥44 · placeholder อ่านได้ · ชื่อห้องมาก่อน · ไอคอนการ์ดสายบรรทัดแรก`, async () => {
    test.setTimeout(600_000);
    const room = kind === "channel" ? data().fitChannel : data().fitDm;
    const bad: string[] = [];
    const rows: string[] = [];
    for (const locale of LOCALES) {
      for (const zoom of ZOOMS) {
        const { ctx, page } = await open(who, room, locale, zoom);
        for (const w of WIDTHS) {
          await page.setViewportSize({ width: w, height: 740 });
          await page.waitForTimeout(150);
          const m = await page.evaluate(measure);
          const tag = `${kind} ${locale} ${w}px ${zoom}%`;
          rows.push(`${tag}: ph ${m.placeholder.need}/${m.placeholder.have} quick ${m.quick} name ${m.title.shown}/${m.title.full} card ${m.card ? Math.round(m.card.icon - m.card.line) : "-"} small ${m.small.join(",") || "-"}`);
          if (m.overflow > 1) bad.push(`${tag}: ล้นแนวนอน ${m.overflow}px`);
          if (m.small.length) bad.push(`${tag}: ปุ่มเล็ก/หลุดจอ ${m.small.join(", ")}`);
          if (m.placeholder.need > m.placeholder.have + 1) bad.push(`${tag}: placeholder "${m.placeholder.text}" ต้อง ${m.placeholder.need}px มี ${m.placeholder.have}px`);
          // ชื่อห้องมาก่อน: แสดงได้ครบ หรืออย่างน้อย 96px (≈ 6–8 ตัวอักษร) ก่อนสถานะ/ปุ่ม
          if (m.title.shown < Math.min(m.title.full, 96) - 1) bad.push(`${tag}: ชื่อห้องเหลือ ${m.title.shown}px จาก ${m.title.full}px`);
          if (m.card && Math.abs(m.card.icon - m.card.line) > 4) bad.push(`${tag}: ไอคอนการ์ดสายห่างบรรทัดแรก ${Math.round(m.card.icon - m.card.line)}px`);
          if (locale === "th" && w === 344 && zoom === 130) await page.screenshot({ path: `${SHOTS}/${kind}-344-130-th-${LABEL}.png` });
          // ปุ่มวิดีโอเข้าเมนู … แล้วยังโทรได้จากเมนู (ไม่หายไปเฉยๆ)
          if (LABEL === "after" && kind !== "channel" && (await page.getByTestId("hdr-video").count()) === 0) {
            const more = page.locator(".app-top .menu > button");
            await more.click();
            await expect(page.getByTestId("menu-video"), `${tag}: วิดีโอในเมนู …`).toBeVisible();
            await more.click();
            await expect(page.getByTestId("menu-video")).toHaveCount(0);
          }
          if (locale === "en" && w === 344 && zoom === 130) await page.screenshot({ path: `${SHOTS}/${kind}-344-130-en-${LABEL}.png` });
        }
        await ctx.close();
      }
    }
    console.log(rows.join("\n"));
    expect(bad, bad.join("\n")).toEqual([]);
  });
}
