/**
 * #ixzy-assistant (issue #267): น้อง AaiixZ = อิ๊กซี่ทุกจุดที่ผู้ใช้เห็น · คำเตือน AI อ่านได้ครบ · พื้นแถบพิมพ์ต่อถึงขอบล่าง
 * 320/360/390/1280 · สว่าง/มืด · กระจก 2 แบบ/ทึบ · 6 ภาษา · ตัวหนังสือ 1.3 เท่า (ไม่ส่งข้อความ = ใช้บัญชีร่วมได้)
 */
import { expect, test, type Browser, type Page } from "@playwright/test";

const BASE = "https://localhost:8790";
async function open(b: Browser, path: string, { look = "glass-b", theme = "light", lang = "th", w = 390, h = 780 } = {}) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: h }, storageState: ".e2e/state/mint.json" });
  await ctx.addCookies(Object.entries({ lang, arena_look: look, arena_theme: theme }).map(([name, value]) => ({ name, value, url: BASE })));
  const p = await ctx.newPage();
  await p.goto(path);
  if (path === "/chat/support") {
    await expect(p.locator('.ixzy-face')).toBeVisible();
    const ok = p.locator('[data-testid="support-notice"] button.btn-primary');
    if (await ok.count()) await ok.click();
    await expect(p.getByTestId("support-face")).toBeVisible();
  }
  return { ctx, p };
}
/** สีเฉลี่ยของจุด 2 จุด (เหนือ/ใต้ขอบล่างของแถบพิมพ์) จากภาพจริง */
async function seam(p: Page) {
  const box = (await p.locator(".composer").boundingBox())!;
  const vh = p.viewportSize()!.height;
  const bottom = Math.round(box.y + box.height);
  if (bottom + 4 > vh) return 0; // แถบชิดขอบจออยู่แล้ว
  const png = (await p.screenshot({ clip: { x: Math.round(box.x) + 1, y: bottom - 6, width: 2, height: 12 } })).toString("base64");
  return p.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const at = (y: number) => [...g.getImageData(1, y, 1, 1).data];
    const [a, b] = [at(1), at(img.height - 2)];
    return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  }, png);
}

test("ทุกจุดเป็นอิ๊กซี่ ไม่มีหัวหุ่นเหลือ · ตัวเต็มมีขนาดกันหน้ากระโดด · แถวรายการครอปหน้า 48 px", async ({ browser }) => {
  const { ctx, p } = await open(browser, "/chat/home");
  const row = p.getByTestId("support-row");
  await expect(row.locator(".ixzy-head")).toBeVisible();
  expect(await row.locator(".ixzy-head").boundingBox()).toMatchObject({ width: 48, height: 48 });
  for (const path of ["/chat/home", "/chat/support", "/chat/settings/assistant"]) {
    await p.goto(path);
    await expect(p.locator(".ixzy-face, .ixzy-head").first()).toBeVisible();
    expect(await p.locator('image[href*="robot-"]').count(), path).toBe(0);
  }
  await p.goto("/chat/support?preview=eyes");
  await expect(p.locator('[data-testid="ixzy-grid"] figure')).toHaveCount(11);
  const faces = await p.locator('[data-testid="ixzy-grid"] .ixzy-face').evaluateAll((els) => els.map((e) => e.querySelector(".rb-eyes")!.innerHTML.replace(/id="[^"]*"|url\([^)]*\)/g, "") + e.querySelector(".ix-mouth")!.innerHTML.replace(/id="[^"]*"|url\([^)]*\)/g, "")));
  expect(new Set(faces).size, "11 โหมด หน้าไม่ซ้ำกัน").toBe(11);
  const sizes = await p.evaluate(async () => Promise.all(["body", "head"].map(async (n) => (await (await fetch(`/chat/ai/ixzy-${n}.webp`)).blob()).size)));
  expect(sizes[0]).toBeLessThanOrEqual(20 * 1024);
  await ctx.close();
});

test("ปิดการเคลื่อนไหวของเครื่อง = อิ๊กซี่นิ่ง", async ({ browser }) => {
  const { ctx, p } = await open(browser, "/chat/support?preview=eyes");
  await p.emulateMedia({ reducedMotion: "reduce" });
  expect(await p.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target?.closest(".robot")).length)).toBe(0);
  await ctx.close();
});

for (const look of ["glass-a", "glass-b", "solid"]) {
  test(`ห้องผู้ช่วย ${look}: คำเตือนอ่านได้ครบ 6 ภาษา · พื้นแถบพิมพ์ต่อถึงขอบล่าง · หน้าไม่ล้น`, async ({ browser }) => {
    for (const theme of ["light", "dark"]) {
      const { ctx, p } = await open(browser, "/chat/support", { look, theme });
      for (const lang of theme === "light" ? ["th", "en", "zh-Hans", "ko", "lo", "vi"] : ["th"]) {
        await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
        await p.goto("/chat/support");
        await expect(p.getByTestId("support-face")).toBeVisible();
        for (const [w, h, scale] of [[320, 640, 1], [360, 640, 1.3], [390, 780, 1], [1280, 800, 1]]) {
          await p.setViewportSize({ width: w, height: h });
          await p.evaluate((s) => (document.documentElement.style.fontSize = s === 1 ? "" : `${16 * s}px`), scale);
          const at = `${look} ${theme} ${lang} ${w}`;
          const note = p.locator(".support-face-line");
          const cut = await note.evaluate((e) => [e, ...e.children].filter((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0).length + (getComputedStyle(e.lastElementChild!).textOverflow === "ellipsis" ? 1 : 0));
          expect(cut, `คำเตือนถูกตัด ${at}`).toBe(0);
          expect(await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight].map((x) => Math.max(0, x))), at).toEqual([0, 0]);
          expect(await seam(p), `รอยต่อใต้แถบพิมพ์ ${at}`).toBeLessThanOrEqual(10);
          const face = (await p.locator('[data-testid="support-face"] .ixzy-face').boundingBox())!;
          expect(face.height, at).toBeGreaterThanOrEqual(119);
          expect(face.height, at).toBeLessThanOrEqual(191);
        }
      }
      await ctx.close();
    }
  });
}
