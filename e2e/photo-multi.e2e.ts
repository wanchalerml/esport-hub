/**
 * #photo-multi (issue #207 PR 3): เลือกหลายรูป → หน้าดูก่อนส่ง (เอาออก · เรียง · คำบรรยาย) → ข้อความเดียว → ตาราง + "+N" → ตัวดูรูป
 * ล้มบางรูป = ลองใหม่เฉพาะรูปนั้น · ยกเลิก = ลบรูปที่อัปโหลดแล้ว · วาง/ลากวาง · GIF/รูปที่ย่อไม่ได้ไม่มี EXIF · 320/360 × 100/150% × 6 ภาษา → docs/review/photo-multi/
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/photo-multi";
test.describe.configure({ mode: "serial" });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { pmDm: string }).pmDm;

/** WebView textZoom (ชุดเดียวกับ e2e/chat-room-fit) */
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

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "touch ผ่าน CDP — Chromium");
  browser = await chromium.launch();
});
test.afterAll(async () => browser?.close());

async function open(who: "pm1" | "pm2", o: { lang?: string; zoom?: number; width?: number; dpr?: number; before?: (p: Page) => Promise<void>; room?: string } = {}) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: o.width ?? 360, height: 760 },
    deviceScaleFactor: o.dpr ?? 1,
    hasTouch: true,
    isMobile: true,
    storageState: `${STATE}/${who}.json`,
  });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  await ctx.addInitScript(textZoom, o.zoom ?? 1);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await o.before?.(page);
  await page.goto(`${BASE}/c/${encodeURIComponent(o.room ?? room())}`);
  await page.waitForSelector(".composer textarea");
  await expect(page.locator(".msgs")).toBeVisible();
  return { ctx, page, errors };
}

/** นิ้วจริง (CDP touch): กดค้าง ms หรือลาก dx/dy */
async function finger(page: Page, loc: Locator, o: { ms?: number; dx?: number; dy?: number; x0?: number }) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  const x = o.x0 ?? b.x + Math.min(b.width / 2, 60);
  const y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8 && (o.dx || o.dy); i++) {
    await page.waitForTimeout(16);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + ((o.dx ?? 0) * i) / 8, y: y + ((o.dy ?? 0) * i) / 8 }] });
  }
  await page.evaluate((t) => new Promise((ok) => setTimeout(ok, t)), o.ms ?? 30); // จับเวลาในหน้าเว็บ (เครื่องหน่วง = แตะกับยกมาพร้อมกัน)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}
type F = { name: string; mimeType: string; buffer: Buffer };
/** รูปสีล้วนมีเลขกำกับ (วาดใน browser) */
async function pics(p: Page, n: number): Promise<F[]> {
  const list = await p.evaluate(async (count) => {
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const c = document.createElement("canvas");
      [c.width, c.height] = i % 2 ? [900, 600] : [600, 900];
      const g = c.getContext("2d")!;
      g.fillStyle = `hsl(${i * 36} 60% 45%)`;
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "#fff";
      g.font = "300px sans-serif";
      g.textAlign = "center";
      g.fillText(String(i + 1), c.width / 2, c.height / 2 + 100);
      out.push(c.toDataURL("image/png").split(",")[1]);
    }
    return out;
  }, n);
  return list.map((b, i) => ({ name: `${i + 1}.png`, mimeType: "image/png", buffer: Buffer.from(b, "base64") }));
}
/**
 * ให้การอัปโหลดครั้งที่ระบุล้ม (507) หรือค้างไม่ตอบ — จำลองในหน้าเว็บ ไม่ดักผ่าน Playwright:
 * บน CI การอัปโหลดขนานที่ถูกดักค้างไม่จบเกิน 30 วิ (ข้อที่ไม่ดักไม่เคยค้าง) · รูปอื่นจึงวิ่งตรงถึงเซิร์ฟเวอร์เหมือนผู้ใช้จริง
 */
type Up = { n: number; fail: number[]; hang: number[]; log: string[] };
const uploads = (p: Page, o: Partial<Up>) =>
  p.evaluate((v) => {
    const w = window as unknown as { __up?: Up };
    if (w.__up) return void Object.assign(w.__up, v);
    const up = (w.__up = { n: 0, fail: [], hang: [], log: [], ...v });
    const real = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (!String(url).includes("/api/upload?")) return real(url, init);
      const i = ++up.n;
      const note = (x: string) => up.log.push(`${Math.round(performance.now())} #${i} ${x}`);
      note("start");
      if (up.hang.includes(i)) return new Promise<Response>((_, no) => init!.signal!.addEventListener("abort", () => (note("abort"), no(new DOMException("", "AbortError")))));
      if (up.fail.includes(i)) return new Response(JSON.stringify({ error: "storage_full" }), { status: 507 });
      const r = await real(url, init).catch((e: Error) => (note(e.name), Promise.reject(e)));
      note(String(r.status));
      return r;
    };
  }, o);
const upCount = (p: Page) => p.evaluate(() => (window as unknown as { __up: Up }).__up.n);
const pick = (p: Page, f: F[]) => p.getByTestId("image-input").setInputFiles(f);
const sheet = (p: Page) => p.getByTestId("photo-sheet");
const tiles = (p: Page) => sheet(p).locator(".photo-strip [data-state]");
// อัปโหลดหลายรูปบนเครื่อง CI ที่หน่วง = รอผลจริง (ปุ่มกลับมากดได้ / แผ่นปิด) ไม่ใช่ 5 วิ
const settled = async (p: Page) => {
  await p.getByTestId("photo-send").and(p.locator(":enabled")).waitFor({ timeout: 30_000 }).catch(() => {});
  const log = await p.evaluate(() => (window as unknown as { __up?: Up }).__up?.log ?? []);
  await expect(p.getByTestId("photo-send"), `ลำดับคำขอ: ${log.join(" · ")}`).toBeEnabled({ timeout: 1 });
};
const closed = (p: Page) => expect(sheet(p)).toHaveCount(0, { timeout: 30_000 });
const lastMsg = (p: Page) => p.locator(".msg[data-mid]").last();

test("6 รูป: เอาออก · เรียง · คำบรรยาย → ข้อความเดียว ตาราง 4 + (+1) · อีกฝั่งเห็นลำดับเดียวกัน · +N แล้วเปิดตัวดูได้ทุกรูป", async () => {
  const [a, b] = [await open("pm1"), await open("pm2")];
  const p = a.page;
  const cap = `ทริป ${Date.now().toString(36)}`;
  const ups: string[] = [];
  p.on("response", async (r) => {
    if (r.url().includes("/api/upload?")) ups.push(((await r.json()) as { key: string }).key);
  });
  await pick(p, await pics(p, 6));
  await expect(tiles(p)).toHaveCount(6);
  await expect(sheet(p)).toContainText("รูปที่ 1 จาก 6");
  expect(ups).toEqual([]); // ยังไม่กดส่ง = ยังไม่มีอะไรออกจากเครื่อง
  await p.getByTestId("photo-remove").tap();
  await expect(tiles(p)).toHaveCount(5);
  const first = await tiles(p).first().locator("img").getAttribute("src");
  await p.getByTestId("photo-right").tap();
  await expect(sheet(p)).toContainText("รูปที่ 2 จาก 5");
  expect(await tiles(p).nth(1).locator("img").getAttribute("src")).toBe(first);
  await expect(p.getByTestId("photo-left")).toBeEnabled();
  await sheet(p).locator("textarea").fill(cap);
  const sent = p.waitForRequest((r) => r.url().endsWith("/messages") && r.method() === "POST");
  await p.getByTestId("photo-send").tap();
  const keys = ((await sent).postDataJSON() as { attachments: string[] }).attachments;
  expect(keys).toHaveLength(5);
  await expect.poll(() => [...ups].sort()).toEqual([...keys].sort());
  await closed(p);
  for (const q of [p, b.page]) {
    const m = q.locator(".msg[data-mid]", { hasText: cap });
    await expect(m).toHaveCount(1);
    await expect(m.locator(".photo-cell")).toHaveCount(4);
    await expect(m.getByTestId("photo-more")).toHaveText("+1");
    await m.getByTestId("photo-more").tap();
    await expect(m.locator(".photo-cell")).toHaveCount(5);
    const srcs = await m.locator("img.att").evaluateAll((l) => l.map((x) => (x as HTMLImageElement).src));
    srcs.forEach((s, i) => expect(s).toContain(keys[i].split("/").pop()!.split(".")[0]));
    await m.getByTestId("photo-thumb").nth(4).tap();
    await expect(q.getByTestId("photo-viewer-img")).toHaveAttribute("src", new RegExp(keys[4].split("/").pop()!.split(".")[0]));
    await q.getByTestId("photo-viewer-close").tap();
    // คำบรรยายอยู่ใต้รูป
    const [g, t] = [(await m.getByTestId("photo-grid").boundingBox())!, (await m.getByText(cap).first().boundingBox())!];
    expect(t.y).toBeGreaterThanOrEqual(g.y + g.height - 1);
  }
  expect([...a.errors, ...b.errors]).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test("อัปโหลดล้ม 1 จาก 3: ไม่ส่งครึ่งเดียว · ลองใหม่ยิงเฉพาะรูปที่ล้ม · เกิน 10 รูปบอก · ยกเลิก = ลบรูปที่อัปโหลดแล้ว · ปุ่มย้อนกลับปิดแผ่น", async () => {
  const a = await open("pm1");
  const p = a.page;
  let msgs = 0;
  await uploads(p, { fail: [2] });
  p.on("request", (r) => {
    if (r.url().endsWith("/messages") && r.method() === "POST") msgs++;
  });
  await pick(p, await pics(p, 3));
  await p.getByTestId("photo-send").tap();
  await expect(sheet(p).locator('[data-state="failed"]')).toHaveCount(1, { timeout: 30_000 });
  await settled(p); // รูปอื่นอัปโหลดจบแล้วด้วย
  await expect(sheet(p)).toContainText("1 รูปอัปโหลดไม่สำเร็จ ยังไม่ได้ส่ง");
  await expect(p.getByTestId("photo-send")).toContainText("ลองใหม่ 1 รูป");
  expect([await upCount(p), msgs]).toEqual([3, 0]);
  await p.getByTestId("photo-send").tap();
  await closed(p);
  expect([await upCount(p), msgs]).toEqual([4, 1]);
  await expect(lastMsg(p).locator(".photo-cell")).toHaveCount(3);

  // เกิน 10 + ยกเลิกหลังอัปโหลดบางส่วน
  await pick(p, await pics(p, 12));
  await expect(tiles(p)).toHaveCount(10);
  await expect(sheet(p)).toContainText("ไม่เกิน 10 รูป");
  await expect(p.getByTestId("photo-add")).toHaveCount(0);
  for (let i = 0; i < 8; i++) await p.getByTestId("photo-remove").tap();
  await expect(tiles(p)).toHaveCount(2);
  await uploads(p, { n: 0 });
  await p.getByTestId("photo-send").tap();
  await expect(sheet(p).locator('[data-state="failed"]')).toHaveCount(1, { timeout: 30_000 });
  await settled(p); // รูปอื่นอัปโหลดจบแล้วด้วย
  const gone = p.waitForResponse((r) => r.url().endsWith("/api/upload/discard"));
  await p.goBack();
  await closed(p);
  expect(await (await gone).json()).toEqual({ dropped: 1 });
  expect(p.url()).toContain(encodeURIComponent(room()));
  expect(msgs).toBe(1);
  // ส่งข้อความไม่ถึง (เน็ตหลุดหลังอัปโหลด) → กดอีกครั้ง ไม่อัปโหลดซ้ำ
  await uploads(p, { n: 10 });
  await pick(p, await pics(p, 2));
  await p.route(/\/messages$/, (r) => r.abort(), { times: 1 });
  await p.getByTestId("photo-send").tap();
  await expect(sheet(p)).toContainText("ส่งไม่สำเร็จ ลองอีกครั้ง");
  await p.getByTestId("photo-send").tap();
  await closed(p);
  expect(await upCount(p)).toBe(12);
  expect(a.errors.filter((e) => !/507|Failed to load|ERR_FAILED/.test(e))).toEqual([]);
  await a.ctx.close();
});

test("วางจากคลิปบอร์ด · ลากวาง · ตอบกลับ · GIF กับรูปที่ย่อไม่ได้ไม่มี EXIF ในคำขออัปโหลด", async () => {
  const a = await open("pm1");
  const p = a.page;
  const [png] = await pics(p, 1);
  const give = (type: "paste" | "drop", files: { b64: string; type: string }[], text = "") =>
    p.evaluate(
      ({ type, files, text }) => {
        const d = new DataTransfer();
        for (const f of files) d.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], "x", { type: f.type }));
        if (text) d.setData("text/plain", text);
        const t = document.querySelector(".composer textarea")!;
        const init = { bubbles: true, cancelable: true };
        t.dispatchEvent(type === "paste" ? new ClipboardEvent("paste", { ...init, clipboardData: d }) : new DragEvent("drop", { ...init, dataTransfer: d }));
      },
      { type, files, text },
    );
  const f = { b64: png.buffer.toString("base64"), type: "image/png" };
  await give("paste", [f], "ตารางจาก Excel");
  await closed(p);
  await give("paste", [f]);
  await expect(tiles(p)).toHaveCount(1);
  await give("drop", [f, f]);
  await expect(tiles(p)).toHaveCount(3);
  await p.keyboard.press("Escape");
  await closed(p);

  const bin = (s: string) => Buffer.from(s, "latin1");
  const gif = Buffer.concat([bin("GIF89a"), Buffer.from([1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 0]), Buffer.from([0x21, 0xfe, 9]), bin("GPS-17.97"), Buffer.from([0]), Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b])]);
  const exif = bin("Exif\0\0GPS-17.97");
  // JPEG ที่เบราว์เซอร์ถอดรหัสไม่ได้ (ทางสำรองที่เดิมส่งไฟล์ดิบ)
  const odd = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2]), exif, Buffer.from([0xff, 0xda, 0, 3, 1, 5, 6, 0xff, 0xd9])]);
  await p.evaluate(() => {
    const w = window as unknown as { __up: string[] };
    w.__up = [];
    const f = window.fetch;
    window.fetch = async (url, init) => {
      if (String(url).includes("/api/upload?")) w.__up.push(new TextDecoder("latin1").decode(await (init!.body as Blob).arrayBuffer()));
      return f(url, init);
    };
  });
  await pick(p, [{ name: "a.gif", mimeType: "image/gif", buffer: gif }, { name: "b.jpg", mimeType: "image/jpeg", buffer: odd }]);
  await p.getByTestId("photo-send").tap();
  await closed(p);
  const bodies = await p.evaluate(() => (window as unknown as { __up: string[] }).__up);
  expect(bodies).toHaveLength(2);
  for (const b of bodies) expect(b).not.toContain("GPS");
  await expect(lastMsg(p).locator(".photo-cell")).toHaveCount(2);

  // ตอบกลับด้วยรูป: ข้อความรูปมีตัวอย่างต้นฉบับ · แถบตอบกลับหาย
  const tag = `ต้นฉบับ ${Date.now().toString(36)}`;
  await p.locator(".composer textarea").fill(tag);
  await p.locator(".composer button[type=submit]").click();
  const src = p.locator(".msg[data-mid]", { hasText: tag }).last();
  await expect(src).toBeVisible();
  await finger(p, src.locator(".bubble"), { ms: 700 });
  await p.getByTestId("sheet-reply").tap();
  await pick(p, [png]);
  await p.getByTestId("photo-send").tap();
  await closed(p);
  await expect(lastMsg(p).getByTestId("quote")).toContainText(tag);
  await expect(lastMsg(p).locator("img.att")).toHaveCount(1);
  await expect(p.getByTestId("reply-bar")).toHaveCount(0);
  expect(a.errors).toEqual([]);
  await a.ctx.close();
});

test("อัปโหลดค้างไม่ตอบ: ครบ 60 วิ = ล้ม ลองใหม่ได้ ไม่ติดที่กำลังอัปโหลด", async () => {
  const a = await open("pm1");
  const p = a.page;
  await p.clock.install();
  await uploads(p, { hang: [1] });
  await pick(p, await pics(p, 2));
  await p.getByTestId("photo-send").tap();
  await expect(sheet(p).locator('[data-state="done"]')).toHaveCount(1, { timeout: 30_000 });
  await expect(p.getByTestId("photo-send")).toBeDisabled();
  await p.clock.runFor(61_000);
  await expect(sheet(p).locator('[data-state="failed"]')).toHaveCount(1);
  await p.getByTestId("photo-send").tap();
  await closed(p);
  await expect(lastMsg(p).locator("img.att")).toHaveCount(2);
  expect(await upCount(p)).toBe(3);
  await a.ctx.close();
});

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`หน้าจอส่งรูป ${lang}: 320/360 px × 100/150% ไม่ล้น · ปุ่ม ≥ 44px`, async () => {
    for (const [width, zoom] of [[320, 1], [320, 1.5], [360, 1], [360, 1.5]] as const) {
      const tag = `${lang}-${width}-${zoom * 100}`;
      const a = await open("pm1", { lang, zoom, width, dpr: 2 });
      const p = a.page;
      await uploads(p, { fail: [1] });
      await pick(p, await pics(p, 6));
      await expect(tiles(p)).toHaveCount(6);
      const fits = async (what: string) => {
        expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${what}`).toBe(true);
        for (const x of await sheet(p).locator("button:visible:not(.photo-tile)").all()) {
          const bb = (await x.boundingBox())!;
          expect(Math.min(bb.width, bb.height), `${tag} ${what}`).toBeGreaterThanOrEqual(43.9);
          expect(bb.x + bb.width, `${tag} ${what}`).toBeLessThanOrEqual(width + 0.5);
        }
        await expect(p.getByTestId("photo-send"), `${tag} ${what}`).toBeInViewport({ ratio: 1 });
      };
      await fits("เลือก");
      await p.screenshot({ path: `${SHOTS}/pick-${tag}.png` });
      await p.getByTestId("photo-send").tap();
      await expect(sheet(p).locator('[data-state="failed"]')).toHaveCount(1, { timeout: 30_000 });
      await settled(p); // รูปอื่นอัปโหลดจบแล้วด้วย
      await fits("ล้ม");
      await p.screenshot({ path: `${SHOTS}/fail-${tag}.png` });
      if (width === 320 && zoom > 1) {
        // จอเตี้ย/ฟอนต์กว้าง (เนื้อหาสูงกว่าจอ): ปุ่มส่งยังอยู่ในจอเสมอ ส่วนบนเลื่อนได้
        await p.setViewportSize({ width, height: 520 });
        await fits("ล้ม จอเตี้ย");
        await p.screenshot({ path: `${SHOTS}/short-${tag}.png` });
        await p.setViewportSize({ width, height: 760 });
      }
      if (width === 360 && zoom === 1) {
        await sheet(p).locator("textarea").fill(lang === "th" ? "ทริปวังเวียงสุดสัปดาห์นี้" : "Weekend trip");
        await p.getByTestId("photo-send").tap();
        await closed(p);
        await expect(lastMsg(p).getByTestId("photo-more")).toHaveText("+2");
        await expect.poll(() => lastMsg(p).locator("img.att").evaluateAll((l) => l.every((x) => (x as HTMLImageElement).naturalWidth > 0))).toBe(true);
        await p.waitForTimeout(400);
        await p.screenshot({ path: `${SHOTS}/room-${tag}.png` });
      } else await p.getByTestId("photo-cancel").tap();
      await a.ctx.close();
    }
  });
