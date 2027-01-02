/** #ixzy-season + ตัวเลือกเสียงในตั้งค่า (issue #272) — 3 เบราว์เซอร์ */
import { expect, test, type Browser } from "@playwright/test";

const BASE = "https://localhost:8790/chat";
async function open(browser: Browser, at: string, theme = "light", w = 390) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: w, height: 800 }, storageState: ".e2e/state/nok.json" });
  await ctx.addCookies([["lang", "th"], ["arena_theme", theme]].map(([name, value]) => ({ name, value, url: BASE })));
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(at));
  return { ctx, p };
}

test("หัวห้องผู้ช่วยใส่ชุดตามวัน (เวลาไทย) · โหลดเฉพาะชุดที่ใช้ · แถวรายการไม่ใส่ · วันธรรมดา = ตัวปกติ", async ({ browser }) => {
  for (const [at, want] of [["2027-12-25T05:00:00Z", "xmas"], ["2027-01-02T16:59:00Z", "newyear"], ["2027-01-02T17:00:00Z", null], ["2027-04-14T05:00:00Z", "songkran"]] as const) {
    const { ctx, p } = await open(browser, at);
    const got: string[] = [];
    p.on("request", (r) => r.url().includes("/ai/season/") && got.push(r.url().split("/").pop()!));
    await p.goto(`${BASE}/home`);
    await expect(p.getByTestId("support-row").locator(".ixzy-small")).toBeVisible();
    await expect(p.locator(".ix-dress")).toHaveCount(0);
    await p.goto(`${BASE}/support`);
    await expect(p.locator(".ixzy-face").first()).toBeVisible();
    if (want) await expect(p.locator(".ixzy-face").first()).toHaveAttribute("data-season", want);
    else {
      await p.waitForTimeout(600);
      await expect(p.locator(".ixzy-face[data-season]")).toHaveCount(0);
    }
    await expect.poll(() => [...new Set(got)]).toEqual(want ? [`${want}.webp`] : []);
    await ctx.close();
  }
});

test("ทุกชุด: ไฟล์ ≤ 13 KB · ตัวไม่เล็กลงเกิน 11% · ของประกอบอยู่ในกรอบ ไม่ทับคำเตือน · หน้าไม่ล้น", async ({ browser }) => {
  for (const [name, at] of [["cny", "2027-02-06"], ["love", "2027-02-14"], ["songkran", "2027-04-14"], ["halloween", "2027-10-31"], ["xmas", "2027-12-25"], ["newyear", "2028-01-01"]])
    for (const [w, theme] of [[320, "light"], [390, "dark"], [1280, "light"]] as const) {
      const { ctx, p } = await open(browser, `${at}T05:00:00Z`, theme, w);
      await p.goto(`${BASE}/support`);
      await expect(p.locator(`.ixzy-face[data-season=${name}]`)).toBeVisible();
      const r = await p.evaluate(async (n) => {
        const svg = document.querySelector<SVGSVGElement>(".ixzy-face")!;
        const box = svg.getBoundingClientRect();
        const body = svg.querySelector("image")!.getBoundingClientRect();
        const line = document.querySelector(".support-face-line")?.getBoundingClientRect();
        return { kb: (await (await fetch(`/chat/ai/season/${n}.webp`)).blob()).size / 1024, size: body.height / box.height, under: !line || line.top >= box.bottom - 0.5, wide: document.documentElement.scrollWidth - innerWidth, left: box.left };
      }, name);
      expect(r.kb).toBeLessThanOrEqual(13);
      expect(r.size, name).toBeGreaterThan(0.89);
      expect([r.under, r.wide, r.left >= 0], `${name} ${w}`).toEqual([true, 0, true]);
      await ctx.close();
    }
});

test("ภาพชุดโหลดไม่ขึ้น = ตัวปกติ", async ({ browser }) => {
  const { ctx, p } = await open(browser, "2027-12-25T05:00:00Z");
  await p.route("**/ai/season/*", (r) => r.abort());
  await p.goto(`${BASE}/support`);
  await expect(p.locator(".ixzy-face").first()).toBeVisible();
  await expect(p.locator(".ix-dress")).toHaveCount(0);
  await expect(p.locator(".ixzy-face[data-season]")).toHaveCount(0);
  await ctx.close();
});

test("ตั้งค่าเสียง: ค่าเริ่ม = การ์ตูน · ลองฟังใช้ความสูง/ความเร็วตามแบบ · เลือกปกติแล้วจำในเครื่อง · เสียงแต่งไม่ได้ = พูดเสียงเดิม", async ({ browser }) => {
  const { ctx, p } = await open(browser, "2027-06-01T05:00:00Z");
  await p.addInitScript(() => {
    const w = window as unknown as { __said: { text: string; pitch: number; rate: number; voice?: string }[]; __reject?: boolean };
    w.__said = [];
    class U { pitch = 1; rate = 1; lang = ""; voice?: { name: string }; onstart?: () => void; onend?: () => void; onerror?: () => void; constructor(public text: string) {} }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: U });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      getVoices: () => [{ lang: "th-TH", name: "Niwat" }, { lang: "th-TH", name: "Premwadee" }],
      cancel: () => {},
      speak: (u: U) => {
        w.__said.push({ text: u.text, pitch: u.pitch, rate: u.rate, voice: u.voice?.name });
        setTimeout(() => (w.__reject && u.pitch !== 1 ? u.onerror?.() : (u.onstart?.(), u.onend?.())), 30);
      },
    } });
  });
  await p.goto(`${BASE}/settings/assistant`);
  const said = () => p.evaluate(() => (window as unknown as { __said: unknown[] }).__said.splice(0));
  await expect(p.getByTestId("voice-cartoon")).toBeChecked();
  await p.getByTestId("voice-try").click();
  await expect(p.getByTestId("voice-try")).toHaveAttribute("aria-pressed", "false");
  expect(await said()).toEqual([{ text: "สวัสดีค้าบ ผมน้องอิ๊กซี่ มีอะไรให้ช่วยไหมคับ", pitch: 1.4, rate: 1.08, voice: "Premwadee" }]);
  await p.evaluate(() => ((window as unknown as { __reject: boolean }).__reject = true));
  await p.getByTestId("voice-try").click();
  await expect.poll(() => p.evaluate(() => (window as unknown as { __said: { pitch: number }[] }).__said.map((x) => x.pitch))).toEqual([1.4, 1]);
  await said();
  await p.getByTestId("voice-normal").check();
  await p.reload();
  await expect(p.getByTestId("voice-normal")).toBeChecked();
  await p.getByTestId("voice-try").click();
  await expect.poll(said).toEqual([{ text: "สวัสดีค้าบ ผมน้องอิ๊กซี่ มีอะไรให้ช่วยไหมคับ", pitch: 1, rate: 1, voice: "Niwat" }]);
  await ctx.close();
});
