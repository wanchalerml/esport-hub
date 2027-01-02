/**
 * #chat-video-p2p (issue #265): ส่งวิดีโอจริงระหว่าง 2 เครื่อง (WebRTC ในเครื่อง) — ผู้ส่ง vid1 (Mali) → ผู้รับ vid2 (Nok)
 * ส่งได้ทีละ 1 ไฟล์ต่อคู่ → รันเรียงในไฟล์
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { localSql } from "./local-d1";
import { darkTheme } from "./theme";
import * as en from "../src/i18n/locales/en";
import * as ko from "../src/i18n/locales/ko";
import * as lo from "../src/i18n/locales/lo";
import * as th from "../src/i18n/locales/th";
import * as vi from "../src/i18n/locales/vi";
import * as zh from "../src/i18n/locales/zh-Hans";

const DICTS = { th, en, "zh-Hans": zh, ko, lo, vi };
const STATE = ".e2e/state";
const SHOTS = "docs/review/chat-video";
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: "serial" });

const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { vidDm: string; group: string };
const url = () => `/chat/c/${encodeURIComponent(data().vidDm)}`;
interface Who {
  ctx: BrowserContext;
  page: Page;
  net: string[];
}
async function open(browser: Browser, who: "vid1" | "vid2", o: { at?: string; lang?: string; size?: [number, number]; dark?: boolean } = {}): Promise<Who> {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width: o.size?.[0] ?? 390, height: o.size?.[1] ?? 844 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
    storageState: `${STATE}/${who}.json`,
  });
  await ctx.addCookies([{ name: "lang", value: o.lang ?? "th", url: "https://localhost:8790" }]);
  if (o.dark) await darkTheme(ctx);
  const page = await ctx.newPage();
  const net: string[] = [];
  page.on("websocket", (w) => {
    w.on("framesent", (f) => void net.push(`> ${f.payload}`));
    w.on("framereceived", (f) => void net.push(`< ${f.payload}`));
  });
  page.on("request", (r) => r.url().includes("/api/") && r.postData() && net.push(`> ${r.postData()}`));
  await page.goto(o.at ?? url());
  await expect(page.locator(".composer textarea")).toBeEnabled();
  await expect.poll(() => net.some((x) => x.startsWith("<") && x.includes('"t":"hello"'))).toBe(true);
  return { ctx, page, net };
}
const card = (p: Page, s: string) => p.locator(`[data-testid=vid-card][data-state=${s}]`);

/** วิดีโอ webm จริง (วาดจาก canvas) + ก้อน Void ต่อท้ายให้ได้ขนาดที่ต้องการ (ยังเล่นได้) */
let clip: Buffer;
function sized(total: number): Buffer {
  const head = Buffer.alloc(9);
  head[0] = 0xec;
  head.writeUIntBE(total - clip.length - 9, 3, 6);
  head[1] = 0x01;
  const body = Buffer.alloc(total - clip.length - 9);
  for (let i = 0; i < body.length; i += 4093) body[i] = i % 251;
  return Buffer.concat([clip, head, body]);
}
test.beforeAll(async ({ browser, browserName }) => {
  // เปิดจาก localhost: Firefox ไม่หาเส้นทาง WebRTC ให้ · WebKit ใช้ชื่อ .local ที่เครื่อง CI หาไม่เจอ
  test.skip(browserName !== "chromium", "ส่งจริงผ่าน WebRTC — Chromium");
  const p = await browser.newPage();
  const b64 = await p.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
    const g = c.getContext("2d")!;
    const draw = (i: number) => {
      const s = g.createLinearGradient(0, 0, 0, 360);
      s.addColorStop(0, "#7cc7f2");
      s.addColorStop(1, "#fbe3b5");
      const shape = (c: string, path: () => void) => {
        g.fillStyle = c;
        g.beginPath();
        path();
        g.fill();
      };
      g.fillStyle = s;
      g.fillRect(0, 0, 640, 360);
      shape("#ffd84d", () => g.arc(500, 90, 38, 0, 7));
      shape("#4fa36b", () => {
        g.moveTo(0, 360);
        g.quadraticCurveTo(180, 190, 400, 360);
      });
      shape("#3c8a5a", () => {
        g.moveTo(220, 360);
        g.quadraticCurveTo(460, 200, 680, 360);
      });
      shape("#f5734c", () => g.rect(80 + i * 6, 290, 60, 26));
    };
    draw(0);
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: "video/webm" });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.start();
    for (let i = 0; i < 20; i++) {
      draw(i);
      await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => ((rec.onstop = r), rec.stop()));
    const b = new Uint8Array(await new Blob(parts).arrayBuffer());
    return btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
  });
  clip = Buffer.from(b64, "base64");
  await p.close();
  const { vidDm } = data();
  localSql(`UPDATE profiles SET birth_date = '1990-05-05' WHERE id IN (SELECT user_id FROM dm_members WHERE thread_id = '${vidDm.slice(3)}')`);
});

async function choose(p: Page, buffer: Buffer, name = "IMG_2041-บ้านยาย.webm", mimeType = "video/webm") {
  await p.getByTestId("plus-btn").click();
  const fc = p.waitForEvent("filechooser");
  await p.getByTestId("plus-video").click();
  await (await fc).setFiles({ name, mimeType, buffer });
}
async function ask(A: Who, B: Who, size = clip.length + 50) {
  await choose(A.page, sized(size));
  await A.page.getByTestId("vid-ask").click();
  await expect(card(A.page, "asking")).toBeVisible();
  await expect(card(B.page, "offer")).toBeVisible();
}
const end = async (...w: Who[]) => void (await Promise.all(w.map((x) => x.ctx.close())));

test("ส่งจริง: ขอ → กดรับ → ส่งตรง → เล่น → บันทึกได้ไบต์เดิม · ไม่มีไฟล์/ชื่อไฟล์ผ่านเซิร์ฟเวอร์ · ห้องมีแค่บรรทัดบันทึก", async ({ browser }) => {
  const [A, B] = await Promise.all([open(browser, "vid1"), open(browser, "vid2")]);
  const file = sized(9 * 1024 * 1024 + 321);
  await A.page.getByTestId("plus-btn").click();
  await expect(A.page.getByTestId("plus-video")).toContainText(th.u.vid.row);
  await A.page.waitForTimeout(300);
  await A.page.screenshot({ path: `${SHOTS}/0-menu.png` });
  await A.page.keyboard.press("Escape");
  await expect(A.page.getByTestId("plus-sheet")).toHaveCount(0);
  await choose(A.page, file);
  await expect(card(A.page, "pick")).toContainText("9.0 MB");
  await expect(card(A.page, "pick")).toContainText(th.u.vid.keepOpen);
  await A.page.screenshot({ path: `${SHOTS}/1-pick.png` });
  await A.page.getByTestId("vid-ask").click();
  await expect(card(B.page, "offer")).toContainText("9.0 MB");
  await expect(card(A.page, "asking")).toBeVisible();
  await A.page.screenshot({ path: `${SHOTS}/2-wait.png` });
  await B.page.screenshot({ path: `${SHOTS}/2-offer.png` });
  await B.page.waitForTimeout(700);
  expect([...A.net, ...B.net].filter((x) => x.includes('"op":"signal"'))).toEqual([]); // ยังไม่กดรับ = ไม่มี WebRTC
  await B.page.getByTestId("vid-accept").click();
  await expect(card(B.page, "got")).toBeVisible({ timeout: 40_000 });
  await expect(card(A.page, "note")).toContainText(th.u.vid.sent);
  await expect.poll(() => B.page.getByTestId("vid-play").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640);
  await B.page.getByTestId("vid-play").evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  for (const w of [A, B]) await expect(w.page.getByTestId("vid-line").last()).toContainText(th.u.vid.lineOk);
  await A.page.screenshot({ path: `${SHOTS}/3-sent.png` });
  await B.page.screenshot({ path: `${SHOTS}/3-got.png` });
  const dl = B.page.waitForEvent("download");
  await B.page.getByTestId("vid-save").click();
  const got = await dl;
  expect(got.suggestedFilename()).toMatch(/^AaiixZ-\d{8}-\d{4}\.webm$/);
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  expect(sha(readFileSync((await got.path())!))).toBe(sha(file));
  await expect(B.page.getByTestId("vid-save")).toContainText(th.u.vid.saved);
  const wire = [...A.net, ...B.net].join("\n");
  expect(wire).not.toContain("IMG_2041");
  expect(wire.length).toBeLessThan(200_000);
  await expect(B.page.getByTestId("vid-block")).toBeVisible();
  await B.page.getByTestId("vid-close").click();
  await expect(B.page.getByTestId("vid-card")).toHaveCount(0);
  await end(A, B);
});

test("ไม่รับ · ผู้ส่งยกเลิก · ยกเลิกกลางทาง · เครื่องหลุด = บอกผล ไม่ค้าง", async ({ browser }) => {
  const [A, B] = await Promise.all([open(browser, "vid1"), open(browser, "vid2")]);
  await ask(A, B);
  await B.page.getByTestId("vid-decline").click();
  await expect(card(A.page, "note")).toContainText("ไม่ได้รับวิดีโอ");
  await expect(B.page.getByTestId("vid-card")).toHaveCount(0);
  await ask(A, B);
  await card(A.page, "asking").getByRole("button").click();
  await expect(B.page.getByTestId("vid-card")).toHaveCount(0);
  // ไฟล์ใหญ่ → ยกเลิกกลางทางจากผู้รับ
  await ask(A, B, 40 * 1024 * 1024);
  await B.page.getByTestId("vid-accept").click();
  await expect(card(A.page, "move")).toBeVisible();
  await expect(B.page.getByTestId("vid-pct")).not.toHaveText("0%", { timeout: 20_000 });
  await Promise.all([A.page.screenshot({ path: `${SHOTS}/4-sending.png` }), B.page.screenshot({ path: `${SHOTS}/4-receiving.png` })]);
  await B.page.getByTestId("vid-cancel").click();
  await expect(card(A.page, "note")).toContainText(th.u.vid.why.cancelled);
  await expect(A.page.getByTestId("vid-line").last()).toContainText(th.u.vid.lineFail);
  await A.page.screenshot({ path: `${SHOTS}/5-failed.png` });
  // ผู้ส่งออกจากห้องกลางทาง
  await ask(A, B, 40 * 1024 * 1024);
  await B.page.getByTestId("vid-accept").click();
  await expect(card(B.page, "move")).toBeVisible();
  await A.page.locator("a.back").first().click();
  await expect(card(B.page, "note")).toBeVisible({ timeout: 45_000 });
  await end(A, B);
});

test("ไฟล์ปลอมนามสกุล · ไม่ใช่วิดีโอ · ใหญ่เกิน · อีกฝั่งไม่ได้เปิดแชท = ส่งไม่ได้ · ห้องกลุ่มไม่มีปุ่ม", async ({ browser }) => {
  const A = await open(browser, "vid1");
  await choose(A.page, Buffer.from("<!doctype html><script>alert(1)</script>"), "clip.mp4", "video/mp4");
  await expect(card(A.page, "note")).toContainText(th.u.vid.err.vid_type);
  await A.page.evaluate(() => {
    const d = new DataTransfer();
    d.items.add(new File([new Blob(Array(101).fill(new Uint8Array(1024 * 1024)))], "big.mp4", { type: "video/mp4" }));
    const i = document.querySelector<HTMLInputElement>("[data-testid=video-input]")!;
    i.files = d.files;
    i.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(card(A.page, "note")).toContainText(th.u.vid.err.vid_too_large);
  // อีกฝั่งไม่ได้เปิดห้อง
  await choose(A.page, clip);
  await A.page.getByTestId("vid-ask").click();
  await expect(card(A.page, "note")).toContainText("ไม่ได้เปิดแชทนี้อยู่");
  await A.ctx.close();
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, storageState: `${STATE}/ton.json` });
  const g = await ctx.newPage();
  await g.goto(`/chat/c/${encodeURIComponent(data().group)}`);
  await g.getByTestId("plus-btn").click();
  await expect(g.getByTestId("plus-sheet")).toBeVisible();
  await expect(g.getByTestId("plus-video")).toHaveCount(0);
  await ctx.close();
});

test("ผู้ส่งยังไม่บอกวันเกิด → แผ่นถามวันเกิด · ผู้รับยังไม่บอก → ผู้ส่งเห็นคำกลาง ผู้รับเห็นทางบอกวันเกิด", async ({ browser }) => {
  const ids = localSql<{ id: string; username: string; birth_date: string }>("SELECT id, username, birth_date FROM profiles WHERE username IN ('e2e_vid1','e2e_vid2') ORDER BY username")[0];
  const born = (i: number, d: string | null) => localSql(`UPDATE profiles SET birth_date = ${d ? `'${d}'` : "NULL"} WHERE id = '${ids[i].id}'`);
  try {
    born(1, null);
    const [A, B] = await Promise.all([open(browser, "vid1"), open(browser, "vid2")]);
    await choose(A.page, clip);
    await A.page.getByTestId("vid-ask").click();
    await expect(card(A.page, "note")).toContainText(th.u.vid.err.vid_unavailable);
    await expect(card(B.page, "age")).toBeVisible();
    await Promise.all([A.page.screenshot({ path: `${SHOTS}/6-unavailable.png` }), B.page.screenshot({ path: `${SHOTS}/6-age.png` })]);
    expect(A.net.join("")).not.toMatch(/age_required|birth/);
    await B.page.getByTestId("vid-age").click();
    await expect(B.page.getByRole("dialog")).toBeVisible();
    born(1, "1990-05-05");
    born(0, null);
    await choose(A.page, clip);
    await A.page.getByTestId("vid-ask").click();
    await expect(A.page.getByRole("dialog")).toBeVisible();
    await end(A, B);
  } finally {
    born(0, "1990-05-05");
    born(1, "1990-05-05");
  }
});

for (const [l, d] of Object.entries(DICTS))
  test(`${l}: การ์ดทุกช่วง 320/390/1280 · ตัวหนังสือ 100/150% ไม่ล้น ปุ่ม ≥ 44px`, async ({ browser }) => {
    test.setTimeout(80_000);
    const [A, B] = await Promise.all([open(browser, "vid1", { lang: l }), open(browser, "vid2", { lang: l, dark: l === "en" })]);
    const fit = async (p: Page, state: string) => {
      await expect(card(p, state)).toBeVisible();
      for (const width of [320, 390, 1280]) for (const font of [1, 1.5]) {
        await p.setViewportSize({ width, height: 700 });
        await p.evaluate((f) => document.documentElement.style.setProperty("--arena-ts", String(f)), font);
        const bad = await p.getByTestId("vid-card").evaluate((box) => {
          const out: string[] = [];
          const edge = box.getBoundingClientRect();
          if (edge.left < -0.5 || edge.right > innerWidth + 0.5 || edge.top < 0) out.push(`การ์ด ${edge.left} ${edge.right} ${edge.top}`);
          for (const e of box.querySelectorAll<HTMLElement>("button, a.btn, p, h3, span, video")) {
            const r = e.getBoundingClientRect();
            if (!r.width) continue;
            if (r.right > edge.right + 0.5 || r.left < edge.left - 0.5) out.push(`ล้น ${e.textContent}`);
            if (e.matches("button, a.btn") && (r.height < 43.9 || e.scrollWidth > e.clientWidth + 1)) out.push(`ปุ่ม ${e.textContent} ${r.height}`);
          }
          return out;
        });
        expect(bad, `${l} ${state} ${width} ${font}`).toEqual([]);
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => document.documentElement.style.removeProperty("--arena-ts"));
    };
    await choose(A.page, clip);
    await fit(A.page, "pick");
    await A.page.getByTestId("vid-ask").click();
    await fit(A.page, "asking");
    await fit(B.page, "offer");
    await B.page.screenshot({ path: `${SHOTS}/offer-${l}.png` });
    await B.page.getByTestId("vid-accept").click();
    await fit(B.page, "got");
    await fit(A.page, "note");
    await expect(B.page.getByTestId("vid-line").last()).toContainText(d.u.vid.lineOk);
    await B.page.screenshot({ path: `${SHOTS}/got-${l}.png` });
    if (l === "th") {
      await B.page.setViewportSize({ width: 1280, height: 800 });
      await B.page.screenshot({ path: `${SHOTS}/got-1280.png` });
    }
    await end(A, B);
  });
