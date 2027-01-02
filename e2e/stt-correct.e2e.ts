/**
 * #stt-correct (superapp-94) — เจ้าของข้อความเสียงแก้คำถอดเสียงได้ · ถามยินยอมเก็บคู่ (เสียง + คำถอดเดิม + คำที่แก้) แยกต่างหาก
 * ค่าเริ่ม = ไม่เก็บ · ยินยอมแล้วเก็บใน R2 ส่วนตัว (เทส = R2 จำลองในเครื่อง) · แอดมินตรวจ → ชุดทดสอบ/คำศัพท์ · ถอน = ลบทั้งหมด
 * ภาพ 360/1280 → docs/review/stt-correct
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/stt-correct";
const LAO = "ສະບາຍດີ ທຸກຄົນ ມື້ນີ້ຫຼິ້ນເກມບໍ່";
test.describe.configure({ mode: "serial" });
const room = () => (JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { sttRoom: string }).sttRoom;

let fakeMic: Browser | null = null;
test.afterAll(async () => fakeMic?.close());

async function open(b: Browser, who: string, path: string, width: number, locale: string) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width, height: 800 }, storageState: `${STATE}/${who}.json`, permissions: ["microphone"] });
  await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("mic-explained", "1");
    } catch {
      // ไม่มี storage
    }
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}${path}`);
  return { ctx, page };
}
async function inRoom(p: Page) {
  await p.waitForSelector(".composer textarea");
  await p.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…"));
}
async function hold(p: Page, ms: number) {
  const box = (await p.locator(".mic-btn").boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}
/** fetch จากหน้า (cookie + csrf ของบัญชีนั้น) */
function api<T>(p: Page, path: string, body?: unknown, method = "GET"): Promise<T> {
  return p.evaluate(
    async ([path, body, method]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path as string, { method: method as string, headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" }, body: body ? JSON.stringify(body) : undefined });
      if (!r.ok) throw new Error(`${method} ${path} ${r.status}`);
      return r.json() as Promise<T>;
    },
    [path, body, method] as const,
  );
}
/**
 * (ก) ประวัติห้องโหลดครบแล้ว: ทุกข้อความที่เซิร์ฟเวอร์มี (หน้าแรกเดียวกับ hello) อยู่ใน DOM ครบ → คืน id ทั้งหมด
 * กันนับ "ก่อนอัด" ระหว่างประวัติทยอยมา (ต้นเหตุ stt-correct:51 run 51970486027)
 */
async function historyLoaded(p: Page): Promise<Set<string>> {
  const ids = (await api<{ id: string }[]>(p, `/chat/api/rooms/${encodeURIComponent(room())}/messages`)).map((m) => m.id);
  await expect.poll(() => p.evaluate((ids) => ids.filter((id) => !document.querySelector(`[data-mid="${CSS.escape(id)}"]`)).length, ids)).toBe(0);
  return new Set(ids);
}
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "ไมค์จำลอง + state ร่วม — Chromium");
  fakeMic = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});

test("เจ้าของแก้คำถอด (ลาว) → ถามยินยอม → ยินยอม = เก็บคู่ · ตั้งค่าเห็นจำนวน", async () => {
  for (const width of [360, 1280]) {
    const s = await open(fakeMic!, "stc", `/c/${encodeURIComponent(room())}`, width, "lo");
    await inRoom(s.page);
    // (ค) รันซ้ำได้: เริ่มจาก "ยังไม่ยินยอม + ไม่มีคู่" เสมอ (ถอน = ลบคู่ที่รอบก่อนเก็บไว้) · รอบ 1280 ใช้การยินยอมจากรอบ 360 ของรอบนี้
    if (width === 360) {
      await api(s.page, "/chat/api/stt-pairs/consent", { on: false }, "PUT");
      await s.page.evaluate(() => localStorage.removeItem("stt-pair-later"));
    }
    const known = await historyLoaded(s.page);
    await hold(s.page, 1600);
    // (ข) ชี้ข้อความใหม่ด้วย data-mid (ไม่ใช้ .last() ที่ย้ายไปมาเมื่อมีข้อความเข้า)
    let mid = "";
    await expect
      .poll(async () => (mid = (await s.page.locator(".msg.mine[data-mid]:has(.voice-bubble)").evaluateAll((els, k) => els.map((e) => e.getAttribute("data-mid")!).find((id) => !k.includes(id)) ?? "", [...known]))), { timeout: 8000 })
      .not.toBe("");
    const msg = (p: Page) => p.locator(`.msg[data-mid="${mid}"]`);
    const b = msg(s.page).locator(".voice-bubble");
    await b.locator(".voice-text button.tr-link").click(); // แสดงข้อความ
    await expect(b.getByTestId("voice-transcript")).toContainText("[stt]");
    await expect(b.getByTestId("voice-fixed-tag")).toHaveCount(0);
    await b.getByTestId("voice-fix").click();
    await b.getByTestId("voice-fix-input").fill(LAO);
    await s.page.screenshot({ path: `${SHOTS}/edit-${width}.png` });
    await b.getByTestId("voice-fix-save").click();
    await expect(b.getByTestId("voice-transcript")).toContainText(LAO);
    await expect(b.getByTestId("voice-fixed-tag")).toBeVisible();
    // ยังไม่ยินยอม → ถาม (ข้อความกฎหมาย th/en เท่านั้น · ลาวเห็นอังกฤษ)
    const ask = b.getByTestId("stt-pair-ask");
    if (width === 360) {
      await expect(ask).toBeVisible();
      await expect(ask).toContainText("ຮ່າງ"); // ป้ายร่าง (รอทนาย)
      expect(await noHScroll(s.page)).toBe(true);
      await s.page.screenshot({ path: `${SHOTS}/ask-${width}.png` });
      await ask.getByTestId("stt-pair-agree").click();
      await expect(ask).toHaveCount(0);
    } else {
      // ยินยอมแล้ว (รอบ 360) → ไม่ถามอีก เก็บทันที
      await expect(ask).toHaveCount(0);
    }
    await expect(b.locator(".voice-text")).toContainText("ເກັບຄູ່ນີ້ແລ້ວ");
    // reload: คำที่แก้ค้างอยู่ (DO เก็บ) + ป้ายแก้แล้ว
    await s.page.reload();
    await inRoom(s.page);
    // หลัง reload: ข้อความเดิม (id เดิม) ไม่ขึ้นกับลำดับที่ประวัติทยอยมา
    await historyLoaded(s.page);
    const b2 = msg(s.page).locator(".voice-bubble");
    await b2.locator(".voice-text button.tr-link").click();
    await expect(b2.getByTestId("voice-transcript")).toContainText(LAO);
    await expect(b2.getByTestId("voice-fixed-tag")).toBeVisible();
    await s.page.screenshot({ path: `${SHOTS}/fixed-${width}.png` });
    await s.ctx.close();
  }
  const st = await open(fakeMic!, "stc", "/settings/privacy", 360, "th");
  const card = st.page.getByTestId("stt-pair-settings");
  await expect(card.getByTestId("stt-pair-state")).toContainText("2");
  await card.scrollIntoViewIfNeeded();
  await st.page.screenshot({ path: `${SHOTS}/settings-360.png`, fullPage: true });
  await st.ctx.close();
});

// #stt-room-accuracy: คำที่ปรับโดย AI ต้องบอกบนจอ และแตะดูคำเดิมจากเครื่องได้ (คำตอบ API จำลอง — ขั้นเกลาปิดเป็นค่าเริ่ม)
test("ป้ายปรับคำโดย AI: แตะสลับดูคำเดิม · ไม่ล้นจอ 6 ภาษา", async () => {
  for (const [i, locale] of ["th", "en", "zh-Hans", "ko", "lo", "vi"].entries()) {
    const s = await open(fakeMic!, "stc", `/c/${encodeURIComponent(room())}`, i % 2 ? 1280 : 320, locale);
    await s.page.route(/\/transcribe$/, (r) => r.fulfill({ json: { text: "ตัวที่แปลอัตโนมัติ", raw: "ตัวที่แปรอัตโนมัติ", cached: true, edited: false, lang: "th" } }));
    await inRoom(s.page);
    await historyLoaded(s.page);
    const b = s.page.locator(".msg.mine[data-mid] .voice-bubble").last();
    await b.locator(".voice-text button.tr-link").first().click();
    await expect(b.getByTestId("voice-transcript")).toContainText("ตัวที่แปลอัตโนมัติ");
    const raw = b.getByTestId("voice-raw");
    await expect(raw).toHaveAttribute("aria-pressed", "false");
    await raw.click();
    await expect(b.getByTestId("voice-transcript")).toContainText("ตัวที่แปรอัตโนมัติ");
    await expect(raw).toHaveAttribute("aria-pressed", "true");
    expect(await noHScroll(s.page)).toBe(true);
    await s.page.screenshot({ path: `${SHOTS}/ai-fixed-${locale}.png` });
    await s.ctx.close();
  }
});

test("แอดมินตรวจคู่: ฟัง/เทียบ → ใช้ได้ · ไม่แสดงตัวตนผู้อัด", async () => {
  for (const width of [360, 1280]) {
    const a = await open(fakeMic!, "nok", "/admin/stt-pairs", width, "th");
    const list = a.page.getByTestId("admin-stt-pairs");
    await expect(list).toBeVisible();
    if (width === 360) {
      await expect(list.getByTestId("stt-pair")).toHaveCount(2);
      await expect(list.getByTestId("stt-pair-fixed").first()).toContainText(LAO);
      await expect(list).not.toContainText("STC"); // ไม่มีชื่อ/ไอดีผู้อัด
      expect(await noHScroll(a.page)).toBe(true);
      await a.page.screenshot({ path: `${SHOTS}/admin-${width}.png`, fullPage: true });
      await list.getByTestId("stt-pair-approve").first().click();
      await expect(list.getByTestId("stt-pair")).toHaveCount(1);
      // เสียงเปิดได้เฉพาะแอดมิน (private · no-store)
      const id = ((await (await a.page.request.get(`${BASE}/chat/api/admin/stt-pairs?review=approved`)).json()) as { pairs: { id: string }[] }).pairs[0].id;
      const r = await a.page.request.get(`${BASE}/chat/api/admin/stt-pairs/${id}/audio`);
      expect(r.status()).toBe(200);
      expect(r.headers()["cache-control"]).toContain("no-store");
      const exp = await (await a.page.request.get(`${BASE}/chat/api/admin/stt-pairs/export?lang=`)).json();
      expect(JSON.stringify(exp)).toContain(LAO);
    } else {
      await a.page.screenshot({ path: `${SHOTS}/admin-${width}.png`, fullPage: true });
    }
    await a.ctx.close();
  }
  // คนที่ไม่ใช่แอดมิน = ไม่พบหน้า/ห้าม API
  const s = await open(fakeMic!, "stc", "/admin/stt-pairs", 360, "th");
  await expect(s.page.getByTestId("admin-stt-pairs")).toHaveCount(0);
  expect((await s.page.request.get(`${BASE}/chat/api/admin/stt-pairs`)).status()).toBe(403);
  await s.ctx.close();
});

test("ถอนความยินยอม = ลบคู่ทั้งหมด (R2 + D1) · แก้คำต่อได้แต่ไม่เก็บ", async () => {
  const st = await open(fakeMic!, "stc", "/settings/privacy", 1280, "th");
  const card = st.page.getByTestId("stt-pair-settings");
  await card.getByTestId("stt-pair-withdraw").click();
  await expect(card).toContainText("2");
  await expect(card.getByTestId("stt-pair-agree")).toBeVisible();
  await st.page.screenshot({ path: `${SHOTS}/withdrawn-1280.png`, fullPage: true });
  await st.ctx.close();
  const a = await open(fakeMic!, "nok", "/admin/stt-pairs", 1280, "th");
  // นับเฉพาะคู่จากแชท — คู่จากหน้าอัดลาว (source lab · lao-record-verify.e2e รันขนานกัน) เป็นของผู้ใช้อื่น
  let left = 0;
  for (const review of ["pending", "approved"]) {
    const list = ((await (await a.page.request.get(`${BASE}/chat/api/admin/stt-pairs?review=${review}`)).json()) as { pairs: { source?: string }[] }).pairs;
    left += list.filter((p) => p.source !== "lab").length;
  }
  expect(left).toBe(0);
  await a.ctx.close();
});

// #stt-correct-rate (superapp-95): ตัวเลขยังอยู่หลังถอนคู่ (ไม่ผูกกับการเก็บคู่) · ไม่มีเนื้อความ · ภาพ 360/1280
test("หน้าอัตราแก้: 8 สัปดาห์ · % ถูกแก้ + CER · ไม่มีเนื้อความ", async () => {
  for (const width of [360, 1280]) {
    const a = await open(fakeMic!, "nok", "/admin/stt-rate", width, "th");
    const page = a.page.getByTestId("stt-rate");
    await expect(page.getByTestId("stt-rate-chart")).toBeVisible();
    await expect(page.getByTestId("stt-rate-chart").locator("text")).toHaveCount(3 + 8); // แกน y 3 ขีด + 8 สัปดาห์ (จอแคบซ่อนทีละอัน)
    const fs = await page.getByTestId("stt-rate-chart").locator("text").first().evaluate((t) => (t as SVGTextElement).getBoundingClientRect().height);
    expect(fs).toBeGreaterThanOrEqual(9); // อ่านได้ทั้ง 360/1280
    await expect(page.getByTestId("stt-rate-baseline")).toContainText("99.8%");
    const r = page.getByTestId("stt-rate-table").locator('tbody tr[data-lang="th"]').first(); // ภาษา UI ของผู้อัด (e2e_stc) = th
    await expect(r.locator("td").nth(4)).not.toHaveText("0"); // ถูกแก้ ≥ 1 แม้ถอนคู่แล้ว
    await expect(r.locator("td").nth(5)).toContainText("%");
    await expect(page).not.toContainText(LAO);
    expect(await noHScroll(a.page)).toBe(true); // ตารางเลื่อนในกล่อง ไม่ทำหน้าเลื่อนข้าง
    await a.page.screenshot({ path: `docs/review/stt-correct-rate/rate-${width}.png`, fullPage: true });
    await a.ctx.close();
  }
});
