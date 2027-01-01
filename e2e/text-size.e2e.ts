/** #text-size-web (issue #244): ขนาดตัวหนังสือที่เลือกไว้ในเครื่อง 70–150% — ไม่ล้น ไม่ตัดคำ ปุ่ม ≥44px ช่องพิมพ์ ≥16px · แอป Android และหน้าสายไม่คูณซ้ำ */
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const KEY = "aaiixz-text-size";
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { dm: string; group: string };
const open = async (b: Browser, o: { lang?: string; size?: string; ua?: string } = {}) => {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: `${STATE}/nok.json`, ...(o.ua ? { userAgent: o.ua } : {}) });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: BASE }]);
  const p = await ctx.newPage();
  if (o.size) {
    await p.goto(`${BASE}/chat/login`);
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, o.size] as const);
  }
  return p;
};
const px = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

test("การ์ดในตั้งค่า: เปลี่ยนทันที จำในเครื่อง ไม่มีคำขอขึ้นเซิร์ฟเวอร์ · เปิดใหม่ใช้ก่อนวาดหน้า · กลับ 100% = ลบค่า", async ({ browser }) => {
  const p = await open(browser);
  await p.goto(`${BASE}/chat/settings`);
  const card = p.getByTestId("text-size-card");
  await expect(card.locator('input[value="100"]')).toBeChecked();
  const before = await px(p, ".ts-sample");
  const sent: string[] = [];
  p.on("request", (r) => r.method() !== "GET" && sent.push(r.url()));
  await card.locator('input[value="150"]').check();
  expect(await px(p, ".ts-sample")).toBeCloseTo(before * 1.5, 1);
  expect(await p.evaluate((k) => localStorage.getItem(k), KEY)).toBe("150");
  expect(sent.filter((u) => /text|size|profile/i.test(u))).toEqual([]);
  // ค่าถูกตั้งตั้งแต่ก่อนมี <body> = วาดครั้งแรกก็ขนาดนี้แล้ว
  await p.addInitScript(() => {
    new MutationObserver((_, o) => {
      if (!document.body) return;
      (window as unknown as { __ts: string }).__ts = document.documentElement.style.getPropertyValue("--arena-ts");
      o.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await p.goto(`${BASE}/chat/home`);
  expect(await p.evaluate(() => (window as unknown as { __ts: string }).__ts)).toBe("1.5");
  await p.goto(`${BASE}/chat/settings`);
  await expect(card.locator('input[value="150"]')).toBeChecked();
  await card.locator('input[value="100"]').check();
  expect(await px(p, ".ts-sample")).toBe(before);
  expect(await p.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
  await p.context().close();
});

test("แอป Android: ไม่ใช้ค่านี้และไม่มีการ์ด · ค่าเพี้ยน = 100%", async ({ browser }) => {
  const app = await open(browser, { size: "150", ua: "Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 ArenaApp/1.0" });
  await app.goto(`${BASE}/chat/settings`);
  await expect(app.getByTestId("look-card")).toBeVisible();
  await expect(app.getByTestId("text-size-card")).toBeHidden();
  expect(await px(app, ".app-title")).toBe(17);
  await app.context().close();
  const odd = await open(browser, { size: "999" });
  await odd.goto(`${BASE}/chat/settings`);
  await expect(odd.getByTestId("text-size-card").locator('input[value="100"]')).toBeChecked();
  expect(await px(odd, ".app-title")).toBe(17);
  await odd.context().close();
});

test("หน้าสายใช้ 4 ระดับของตัวเอง: เลือก 150% แล้วตัวหนังสือหน้าสายเท่าเดิม", async ({ browser }) => {
  const p = await open(browser);
  await p.goto(`${BASE}/chat/home`);
  const sizes = () =>
    p.evaluate(() => {
      const d = document.createElement("div");
      d.innerHTML = `<div class="call-ui" data-text="2"><h2>A</h2><span class="cb-tx">B</span><p class="help">C</p><span class="call-btn-sub">D</span></div><div class="call-ended" data-text="2"><p>E</p></div>`;
      document.body.appendChild(d);
      const r = [...d.querySelectorAll("*")].map((e) => getComputedStyle(e).fontSize);
      d.remove();
      return r;
    });
  const normal = await sizes();
  await p.evaluate(() => document.documentElement.style.setProperty("--arena-ts", "1.5"));
  expect(await sizes()).toEqual(normal);
  await p.context().close();
});

for (const lang of ["th", "en", "zh-Hans", "ko", "lo", "vi"])
  test(`${lang}: 70/100/150% × 320/390/1280 — ไม่ล้น ชื่อหน้าและแถบเมนูไม่ถูกตัด ปุ่มไม่เตี้ยลง ช่องพิมพ์ ≥16px`, async ({ browser }) => {
    const p = await open(browser, { lang });
    const bad: string[] = [];
    for (const path of ["/home", "/friends", "/timeline", "/settings", "/settings/privacy", "/new/group", `/c/${data().dm}`]) {
      await p.goto(`${BASE}/chat${path}`);
      // หน้าโครงชั่วคราว (TabLoading) ต้องถูกแทนด้วยหน้าจริงก่อนวัด
      await p.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      await expect.poll(() => p.evaluate(() => `${document.readyState} ${document.fonts.status}`)).toBe("complete loaded");
      await expect(p.locator(".sk-line, .sk-avatar, .sk-bubble")).toHaveCount(0);
      for (const width of [320, 390, 1280]) {
        await p.setViewportSize({ width, height: 844 });
        const low = new Map<string, Set<string>>();
        for (const size of ["70", "150", "100"]) {
          const r = await p.evaluate(
            async ([k, v]) => {
              localStorage.setItem(k, v);
              dispatchEvent(new Event("arena:text-size"));
              await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
              const out: string[] = [];
              const low: string[] = [];
              const W = innerWidth;
              if (document.documentElement.scrollWidth > W + 1) out.push(`หน้ากว้าง ${document.documentElement.scrollWidth}`);
              for (const e of document.querySelectorAll<HTMLElement>("button, a, select, input, textarea, .tab-label, .page-title")) {
                const b = e.getBoundingClientRect();
                const c = getComputedStyle(e);
                if (!b.width || !b.height || c.display === "inline" || c.visibility === "hidden") continue;
                const what = `${e.className || e.tagName} "${(e.textContent ?? "").trim().slice(0, 16)}"`;
                if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && parseFloat(c.fontSize) < 16) out.push(`ช่อง <16px ${what}`);
                if (/^(BUTTON|A)$/.test(e.tagName) && b.height < 43.5) low.push(what);
                let q: HTMLElement | null = e;
                while (q && !/auto|scroll|hidden|clip/.test(getComputedStyle(q).overflowX)) q = q.parentElement;
                if (!q && (b.right > W + 1 || b.left < -1)) out.push(`เลยจอ ${what}`);
                if (/tab-label|page-title/.test(e.className) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3)) out.push(`ถูกตัด ${what}`);
              }
              return { out, low };
            },
            [KEY, size] as const,
          );
          low.set(size, new Set(r.low));
          for (const x of r.out) bad.push(`${path} ${width} ${size}%: ${x}`);
        }
        for (const size of ["70", "150"]) for (const x of low.get(size)!) if (!low.get("100")!.has(x)) bad.push(`${path} ${width} ${size}%: ปุ่มเตี้ยลง ${x}`);
      }
    }
    expect(bad).toEqual([]);
    await p.context().close();
  });
