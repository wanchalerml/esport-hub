/**
 * #esport-call-quality — โทรวิดีโอ 1:1 จริง 2 บัญชี (Chromium · กล้อง/ไมค์จำลอง · P2P ในเครื่อง)
 * - ตัวเลข kbps เสียง/วิดีโอ + MB/นาที ก่อน (ค่าเดิม) / หลัง → docs/review/call-quality.json
 * - Opus FEC/DTX ถูกเจรจาจริง · codec ภาพตามเครื่อง · ตัวบอกสัญญาณ
 * - เน็ตแย่ (จำลองแพ็กเก็ตหลุด 15% + แบนด์วิดท์ต่ำใน getStats): ปิดภาพชั่วคราว เสียงไม่ขาด → เน็ตดีขึ้น ภาพกลับมาเอง
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { openMore } from "./call-more";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
const SHOTS = "docs/review/call-quality";
test.describe.configure({ mode: "serial" });
const dmPath = () => `/c/${encodeURIComponent((JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { qualityDm: string }).qualityDm)}`;
const nums: Record<string, unknown> = {};

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + state ร่วม — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  mkdirSync(SHOTS, { recursive: true });
});
test.afterAll(async () => {
  await browser?.close();
  if (Object.keys(nums).length) writeFileSync("docs/review/call-quality.json", JSON.stringify(nums, null, 2) + "\n");
});

async function open(who: "qa" | "qb", off: boolean, extra: Record<string, unknown> = {}) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/${who}.json`, permissions: ["camera", "microphone"] });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  await ctx.addInitScript((x) => Object.assign(window, x), extra);
  await ctx.addInitScript((off) => {
    const w = window as unknown as { __callStats: unknown[]; __qualityMs: number; __callQualityOff: boolean; __weak: boolean; __lost: number };
    w.__callStats = [];
    w.__qualityMs = 1000;
    w.__callQualityOff = off;
    w.__weak = false;
    w.__lost = 0;
    // เน็ตแย่จำลอง: getStats รายงานแพ็กเก็ตหลุด 15% + แบนด์วิดท์ขาออก 50 kbps (WebRTC ในเครื่องจำลองหลุดจริงไม่ได้)
    const orig = RTCPeerConnection.prototype.getStats;
    RTCPeerConnection.prototype.getStats = async function (this: RTCPeerConnection, ...a: unknown[]) {
      const r = (await (orig as (...x: unknown[]) => Promise<RTCStatsReport>).apply(this, a)) as RTCStatsReport;
      if (!w.__weak) return r;
      const m = new Map<string, Record<string, unknown>>();
      r.forEach((v: Record<string, unknown>, k: string) => {
        const x = { ...v };
        if (x.type === "inbound-rtp") {
          w.__lost += Math.ceil(((x.packetsReceived as number) ?? 0) * 0.0015) + 20;
          x.packetsLost = w.__lost;
        }
        if (x.type === "candidate-pair") x.availableOutgoingBitrate = 50_000;
        m.set(k, x);
      });
      return m as unknown as RTCStatsReport;
    };
  }, off);
  const page = await ctx.newPage();
  await page.goto(`${BASE}${dmPath()}`);
  await page.waitForSelector(".composer textarea");
  await page.waitForFunction(() => !document.querySelector(".composer p.help")?.textContent?.startsWith("…")).catch(() => {});
  return { ctx, page };
}

async function videoCall(off: boolean, extra: Record<string, unknown> = {}) {
  const callee = await open("qb", off, extra);
  const caller = await open("qa", off, extra);
  await caller.page.getByRole("button", { name: "วิดีโอคอล" }).first().click();
  await callee.page.locator(".call-overlay .call-btn.ok").click();
  for (const p of [caller.page, callee.page]) await expect(p.locator(".call-overlay .call-status")).toContainText("เชื่อมต่อแล้ว", { timeout: 20_000 });
  return { caller, callee };
}
const stats = (p: Page) => p.evaluate(() => (window as unknown as { __callStats: { audioKbps: number; videoKbps: number; quality: string }[] }).__callStats);
/** ค่าเฉลี่ย kbps ช่วงท้าย (ฝั่งโทร: ส่ง+รับ) → MB/นาที */
async function measure(p: Page, secs: number) {
  const n0 = (await stats(p)).length;
  await p.waitForTimeout(secs * 1000);
  const s = (await stats(p)).slice(Math.max(n0, 3));
  const avg = (k: "audioKbps" | "videoKbps") => Math.round(s.reduce((a, x) => a + x[k], 0) / Math.max(1, s.length));
  const a = avg("audioKbps");
  const v = avg("videoKbps");
  return { audio_kbps: a, video_kbps: v, mb_per_min: Math.round(((a + v) * 60) / 8 / 1000 * 10) / 10 };
}
/** ภาพที่อีกฝั่งได้รับจริง (ความสูง/เฟรมต่อวิ/QP เฉลี่ย — QP ต่ำ = คมกว่า) */
const inbound = (p: Page) =>
  p.evaluate(async () => {
    const r = await (window as unknown as { __callPc: RTCPeerConnection }).__callPc.getStats();
    let out = { height: 0, fps: 0, qp: 0, codec: "" };
    r.forEach((s: Record<string, unknown>) => {
      if (s.type === "inbound-rtp" && s.kind === "video")
        out = {
          height: Number(s.frameHeight ?? 0),
          fps: Math.round(Number(s.framesPerSecond ?? 0)),
          qp: s.qpSum && s.framesDecoded ? Math.round(Number(s.qpSum) / Number(s.framesDecoded)) : 0,
          codec: String((r.get(s.codecId as string) as { mimeType?: string } | undefined)?.mimeType ?? ""),
        };
    });
    return out;
  });
const senders = (p: Page) =>
  p.evaluate(() => {
    const pc = (window as unknown as { __callPc: RTCPeerConnection }).__callPc;
    return pc.getSenders().map((s) => ({ kind: s.track?.kind, active: s.getParameters().encodings?.[0]?.active !== false, max: s.getParameters().encodings?.[0]?.maxBitrate ?? null }));
  });

/** กรอบเล็ก (ภาพตัวเอง): มี stream กล้องจริง + เฟรมเดินจริง (กล้องจำลอง) — ไม่ใช่กรอบดำ */
const pipFrames = (p: Page) =>
  p.evaluate(async () => {
    const v = document.querySelector<HTMLVideoElement>('[data-testid="call-local"] video');
    if (!v) return { el: false, live: false, w: 0, frames: 0, advanced: false };
    const tr = (v.srcObject as MediaStream | null)?.getVideoTracks()[0];
    const t0 = v.currentTime;
    let frames = 0;
    await new Promise<void>((done) => {
      const end = setTimeout(done, 1500);
      const tick = () => {
        frames++;
        if (frames >= 5) return (clearTimeout(end), done());
        v.requestVideoFrameCallback(tick);
      };
      v.requestVideoFrameCallback(tick);
    });
    return { el: true, live: tr?.readyState === "live" && tr.enabled, w: v.videoWidth, frames, advanced: v.currentTime > t0 };
  });

test("#esport-video-pip-bug: กรอบเล็กมีภาพจริงทั้งฝั่งโทรออก/รับสาย · อีกฝั่งปิดกล้อง = รูป/ชื่อแทนกรอบดำ", async () => {
  const { caller, callee } = await videoCall(false);
  for (const [who, p] of [["caller", caller.page], ["callee", callee.page]] as const) {
    const f = await pipFrames(p);
    expect(f, who).toMatchObject({ el: true, live: true, advanced: true });
    expect(f.w, who).toBeGreaterThan(0);
    expect(f.frames, who).toBeGreaterThanOrEqual(5);
  }
  await expect(callee.page.locator('[data-testid="call-remote"]')).toBeVisible();
  await caller.page.screenshot({ path: `${SHOTS}/pip-caller-384.png` });
  await callee.page.screenshot({ path: `${SHOTS}/pip-callee-384.png` });
  // ฝั่งโทรปิดกล้อง → กรอบเล็กตัวเองเป็นไอคอน · อีกฝั่งเห็นรูป+ชื่อแทนภาพดำ
  await caller.page.locator('[data-testid="call-cam"]').click();
  await expect(caller.page.locator('[data-testid="call-local"]')).toHaveAttribute("data-off", "1");
  await expect(callee.page.locator('[data-testid="call-remote"]')).toBeHidden();
  await expect(callee.page.locator(".call-center h2")).toBeVisible();
  await callee.page.screenshot({ path: `${SHOTS}/pip-peer-cam-off-384.png` });
  await caller.page.screenshot({ path: `${SHOTS}/pip-self-cam-off-384.png` });
  // เปิดกลับ → ภาพกลับมาทั้งสองฝั่ง
  await caller.page.locator('[data-testid="call-cam"]').click();
  await expect(callee.page.locator('[data-testid="call-remote"]')).toBeVisible();
  expect((await pipFrames(caller.page)).advanced).toBe(true);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("ก่อน (ค่าเดิม): วัด kbps/MB ต่อนาที วิดีโอ 1:1", async () => {
  const { caller, callee } = await videoCall(true);
  nums.before_video_1to1 = { ...(await measure(caller.page, 12)), received: await inbound(callee.page) };
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("หลัง: Opus FEC/DTX · codec ตามเครื่อง · ตัวบอกสัญญาณ · เน็ตแย่ = ปิดภาพเหลือเสียง → ดีขึ้นภาพกลับมาเอง", async () => {
  const { caller, callee } = await videoCall(false);
  // เจรจา Opus ตามที่ขอ (fmtp ที่ส่งให้อีกฝั่ง)
  const sdp = await caller.page.evaluate(() => (window as unknown as { __callPc: RTCPeerConnection }).__callPc.remoteDescription?.sdp ?? "");
  expect(sdp).toMatch(/useinbandfec=1/);
  expect(sdp).toMatch(/usedtx=1/);
  expect(sdp).toMatch(/maxaveragebitrate=32000/);
  const codecs = await caller.page.evaluate(async () => {
    const r = await (window as unknown as { __callPc: RTCPeerConnection }).__callPc.getStats();
    const out: string[] = [];
    r.forEach((s: Record<string, unknown>) => {
      if (s.type === "outbound-rtp" && s.codecId) out.push(String((r.get(s.codecId as string) as { mimeType: string }).mimeType));
    });
    return out;
  });
  nums.codecs_after = codecs;
  expect(codecs.some((c) => /opus|red/i.test(c))).toBe(true);
  nums.after_video_1to1_720p = { ...(await measure(caller.page, 12)), received: await inbound(callee.page) };
  // คุณภาพเท่ากับเดิม (360p): บังคับเพดานเดิมทั้งสองฝั่งแล้ววัดซ้ำ
  for (const p of [caller.page, callee.page]) await p.evaluate(() => ((window as unknown as { __force360: boolean }).__force360 = true));
  await caller.page.waitForTimeout(3000);
  nums.after_video_1to1_360p = { ...(await measure(caller.page, 12)), received: await inbound(callee.page) };
  await expect(caller.page.locator(".call-quality")).toBeVisible();
  nums.quality_indicator = await caller.page.locator(".call-quality").getAttribute("data-quality");
  await caller.page.screenshot({ path: `${SHOTS}/active-384.png` });

  // เน็ตแย่: ภาพปิดชั่วคราว เสียงยังส่ง
  await caller.page.evaluate(() => ((window as unknown as { __weak: boolean }).__weak = true));
  await expect(caller.page.locator(".call-quality")).toHaveAttribute("data-quality", "weak", { timeout: 6000 });
  await expect(caller.page.locator(".call-ring-note")).toContainText("ปิดภาพชั่วคราว", { timeout: 10_000 });
  await caller.page.screenshot({ path: `${SHOTS}/weak-384.png` });
  const weak = await senders(caller.page);
  expect(weak.find((s) => s.kind === "video")?.active).toBe(false);
  expect(weak.find((s) => s.kind === "audio")?.active).toBe(true);
  const audioWeak = await measure(callee.page, 4);
  expect(audioWeak.audio_kbps).toBeGreaterThan(8); // เสียงไม่ขาด (อีกฝั่งยังได้ยิน)
  nums.weak_audio_kbps_peer = audioWeak.audio_kbps;
  // เน็ตดีขึ้น → ภาพกลับมาเอง
  await caller.page.evaluate(() => ((window as unknown as { __weak: boolean }).__weak = false));
  await expect(caller.page.locator(".call-ring-note")).toHaveCount(0, { timeout: 15_000 });
  expect((await senders(caller.page)).find((s) => s.kind === "video")?.active).toBe(true);
  await expect(caller.page.locator(".call-quality")).toHaveAttribute("data-quality", "good");
  for (const p of [caller.page, callee.page]) await p.evaluate(() => ((window as unknown as { __force360: boolean }).__force360 = false));
  // อีกฝั่งพับจอ → เราลดภาพที่ส่ง · กลับมา → คืน
  await callee.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await senders(caller.page)).find((s) => s.kind === "video")?.max, { timeout: 5000 }).toBe(100_000);
  await callee.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await senders(caller.page)).find((s) => s.kind === "video")?.max, { timeout: 5000 }).toBeGreaterThan(100_000);
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

const sendParams = (p: Page) =>
  p.evaluate(() => {
    const pc = (window as unknown as { __callPc: RTCPeerConnection }).__callPc;
    return pc.getSenders().map((s) => {
      const e = s.getParameters().encodings?.[0] as (RTCRtpEncodingParameters & { maxFramerate?: number }) | undefined;
      return { kind: s.track?.kind, active: e?.active !== false, max: e?.maxBitrate ?? null, fps: e?.maxFramerate ?? null };
    });
  });
const setHidden = (p: Page, hidden: boolean) =>
  p.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test("#call-data-saver: วิดีโอ 60 วิ ปกติ vs ประหยัด (กล้องปลอม) · ปุ่มสลับจำค่า · MB/นาที · พื้นหลังหยุดส่งภาพ", async () => {
  test.setTimeout(240_000);
  const { caller, callee } = await videoCall(false);
  // ปกติ (Wi-Fi/ไม่รู้เครือข่าย): เพดาน 800k 24fps
  for (const p of [caller.page, callee.page]) await openMore(p);
  await expect(caller.page.locator('[data-testid="call-saver"]')).toHaveAttribute("data-level", "off");
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 10_000 }).toBe(24);
  const normal = await measure(caller.page, 60);
  // สลับเป็นประหยัดทั้งสองฝั่ง (ไม่ renegotiate: ใช้ setParameters)
  const sdpBefore = await caller.page.evaluate(() => (window as unknown as { __callPc: RTCPeerConnection }).__callPc.localDescription?.sdp ?? "");
  for (const p of [caller.page, callee.page]) await p.locator('[data-testid="call-saver"]').click();
  await expect(caller.page.locator('[data-testid="call-saver"]')).toHaveAttribute("data-level", "saver");
  expect(await caller.page.evaluate(() => localStorage.getItem("call-saver"))).toBe("on");
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video"), { timeout: 10_000 }).toMatchObject({ max: 250_000, fps: 15 });
  expect((await sendParams(caller.page)).find((s) => s.kind === "audio")?.max).toBe(24_000);
  expect(await caller.page.evaluate(() => (window as unknown as { __callPc: RTCPeerConnection }).__callPc.localDescription?.sdp ?? "")).toBe(sdpBefore);
  await caller.page.waitForTimeout(4000); // ให้ encoder ลดลงก่อนวัด
  const saver = await measure(caller.page, 60);
  const received = await inbound(callee.page);
  nums.data_saver_60s = { normal, saver, saver_received: received, cut_pct: Math.round((1 - saver.mb_per_min / Math.max(0.01, normal.mb_per_min)) * 100) };
  expect(saver.mb_per_min).toBeLessThan(normal.mb_per_min * 0.75);
  expect(received.height).toBeLessThanOrEqual(360);
  // ตัวนับบนจอ: MB + MB/นาที + ปุ่มใบไม้
  await expect(caller.page.locator('[data-testid="call-rate"]')).toContainText("MB/นาที");
  await caller.page.screenshot({ path: `${SHOTS}/saver-on-384.png` });
  expect(await caller.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // พื้นหลัง/จอดับ: หยุดส่งภาพ เสียงต่อ → กลับมาส่งต่อเอง
  await setHidden(caller.page, true);
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.active, { timeout: 5000 }).toBe(false);
  expect((await sendParams(caller.page)).find((s) => s.kind === "audio")?.active).toBe(true);
  const bg = await measure(callee.page, 6);
  nums.data_saver_background_peer = bg;
  expect(bg.audio_kbps).toBeGreaterThan(4);
  await setHidden(caller.page, false);
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.active, { timeout: 5000 }).toBe(true);
  // สลับกลับเป็นปกติ
  await caller.page.locator('[data-testid="call-saver"]').click();
  await expect(caller.page.locator('[data-testid="call-saver"]')).toHaveAttribute("data-level", "off");
  expect(await caller.page.evaluate(() => localStorage.getItem("call-saver"))).toBe("off");
  await caller.page.locator(".call-btn.end").click();
  await caller.ctx.close();
  await callee.ctx.close();
});

test("#call-data-saver-2: ภาพนิ่ง+เงียบนาน → 5fps · ขยับ = คืนทันที · วางสายแล้วมีสรุป MB", async () => {
  test.setTimeout(120_000);
  const { caller, callee } = await videoCall(false, { __idleAfterMs: 3000 });
  const t0 = Date.now();
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 10_000 }).toBe(24);
  // กล้องปลอมขยับ/มีเสียงบี๊บตลอด → บังคับค่าที่วัด: ภาพนิ่ง + เงียบ
  await caller.page.evaluate(() => Object.assign(window, { __motion: 0, __talkLevel: 0 }));
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 10_000 }).toBe(5);
  await caller.page.locator(".call-status-line").click();
  await expect(caller.page.locator('[data-testid="call-idle"]')).toBeVisible();
  await caller.page.screenshot({ path: `${SHOTS}/idle-5fps-384.png` });
  await caller.page.locator(".call-status-line").click();
  // ขยับ → คืนทันที
  await caller.page.evaluate(() => Object.assign(window, { __motion: 40 }));
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 4000 }).toBe(24);
  await expect(caller.page.locator('[data-testid="call-idle"]')).toHaveCount(0);
  // พูด → ก็คืนเหมือนกัน (เริ่มนับใหม่)
  await caller.page.evaluate(() => Object.assign(window, { __motion: 0, __talkLevel: 0 }));
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 10_000 }).toBe(5);
  await caller.page.evaluate(() => Object.assign(window, { __talkLevel: 0.3 }));
  await expect.poll(async () => (await sendParams(caller.page)).find((s) => s.kind === "video")?.fps, { timeout: 4000 }).toBe(24);
  // ให้สายยาวพอ (≥ 30 วิ) แล้ววาง → สรุปท้ายสาย
  await caller.page.waitForTimeout(Math.max(0, 35_000 - (Date.now() - t0)));
  await caller.page.locator(".call-btn.end").click();
  const sum = caller.page.locator('[data-testid="call-summary"]');
  await expect(sum).toBeVisible();
  await expect(sum).toContainText("สายนี้ใช้");
  await expect(sum).toContainText("MB");
  nums.call_summary_text = await sum.innerText();
  await caller.page.screenshot({ path: `${SHOTS}/summary-384.png` });
  expect(await caller.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const enable = caller.page.locator('[data-testid="call-summary-enable"]');
  if (await enable.count()) {
    await enable.click();
    expect(await caller.page.evaluate(() => localStorage.getItem("call-saver"))).toBe("on");
    await expect(sum).toHaveCount(0);
  }
  await caller.ctx.close();
  await callee.ctx.close();
});

for (const locale of ["th", "en", "zh-Hans", "ko", "lo"]) {
  test(`ตั้งค่าประหยัดเน็ตตอนโทร 384px ${locale}`, async () => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block", viewport: { width: 384, height: 830 }, storageState: `${STATE}/mint.json` });
    await ctx.addCookies([{ name: "lang", value: locale, url: BASE }]);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/settings/notifications`);
    const box = page.locator('[data-guide="data-saver"]');
    await expect(box).toBeVisible();
    await box.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/saver-${locale}-384.png` });
    await ctx.close();
  });
}
