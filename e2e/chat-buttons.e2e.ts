/**
 * #chat-buttons-check (Kelvin "เช็คปุ่มต่างๆว่า icon กับการทำงานถูกต้องตรงกันมั้ย" · superapp-dev-27) + #chat-avatar-blank
 * กดจริงทุกปุ่มที่แก้: รูปโปรไฟล์ (เพื่อน · ข้อความในห้อง · แผงสมาชิก · จอโทร) · ปุ่มกล้องสายกลุ่ม = สถานะ (แบบ 1:1)
 * · ตั้งค่า อัปโหลด = image-plus / ถ่ายรูป = camera-phone · ปุ่มกล้องในช่องพิมพ์ → เมนู ถ่ายรูป / เลือกจากคลัง
 */
import { readFileSync } from "node:fs";
import { chromium, expect, test, type Browser, type Page } from "@playwright/test";

const STATE = ".e2e/state";
const BASE = "https://localhost:8790";
test.describe.configure({ mode: "serial" });
const data = () => JSON.parse(readFileSync(`${STATE}/data.json`, "utf8")) as { avatarDm: string; avatarGroup: string; avatarGpDm: string; avatarGlDm: string };
const room = (r: string) => `${BASE}/chat/c/${encodeURIComponent(r)}`;
// PNG 1×1 จริง (ถอดรหัสได้ → <img> ไม่ตกไปตัวอักษร)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let browser: Browser;
test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สายจริง + state ร่วม — Chromium (กล้อง/ไมค์จำลอง)");
  browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
});
test.afterAll(async () => browser?.close());

async function open(who: "ba" | "bb", url: string, width = 384) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport: { width, height: 830 },
    storageState: `${STATE}/${who}.json`,
    permissions: ["camera", "microphone"],
  });
  await ctx.addCookies([{ name: "lang", value: "th", url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(url);
  return { ctx, page };
}
/** <img> รูปโปรไฟล์ที่ถอดรหัสได้จริง (ไม่ใช่ตัวอักษร · ไม่ใช่รูปเสีย) */
async function expectPic(page: Page, scope: string) {
  const img = page.locator(`${scope} img.avatar-pic`).first();
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute("src", /\/chat\/m\/a\/[A-Za-z0-9_-]{32}\?v=2$/);
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
}

test("ตั้งค่า: ไอคอนอัปโหลด = image-plus · ถ่ายรูป = camera-phone (capture) · อัปโหลดแล้วรูปขึ้นจริง (ไม่ว่าง)", async () => {
  const { ctx, page } = await open("bb", `${BASE}/chat/settings`);
  const up = page.getByRole("button", { name: "อัปโหลดรูป" });
  const shot = page.getByRole("button", { name: "ถ่ายรูป" });
  await expect(up.locator("[data-icon]")).toHaveAttribute("data-icon", "image-plus");
  await expect(shot.locator("[data-icon]")).toHaveAttribute("data-icon", "camera-phone");
  const [cam] = await Promise.all([page.waitForEvent("filechooser"), shot.click()]);
  expect(await cam.element().getAttribute("capture")).toBe("user");
  const [lib] = await Promise.all([page.waitForEvent("filechooser"), up.click()]);
  expect(await lib.element().getAttribute("capture")).toBeNull();
  await lib.setFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  // หน้าครอป → ใช้รูปนี้ (ส่งเป็น WebP)
  await page.locator(".gp-sheet[role=dialog] button.btn-primary").click();
  const pic = page.locator("img.avatar-img").first();
  await expect(pic).toHaveAttribute("src", /\/chat\/m\/a\/[A-Za-z0-9_-]{32}\?v=2$/, { timeout: 10_000 });
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  // ไบต์จริงจาก /chat/m/a (ไม่ใช่ "137,80,...")
  const head = await page.evaluate(async (src) => [...new Uint8Array(await (await fetch(src)).arrayBuffer()).slice(0, 4)], (await pic.getAttribute("src"))!);
  expect(String.fromCharCode(...head)).toBe("RIFF"); // ครอปแล้วเป็น WebP (RIFF…WEBP) ไม่ใช่ข้อความ "82,73,70,..."
  await ctx.close();
});

test("รูปโปรไฟล์ขึ้น: รายชื่อเพื่อน · ข้อความในกลุ่ม · แผงสมาชิก (≥1440) · จอโทร 1:1", async () => {
  // bb ส่งข้อความในกลุ่ม → ba เห็นรูปข้างข้อความ
  const bb = await open("bb", room(data().avatarGroup));
  await bb.page.waitForSelector(".composer textarea");
  await bb.page.fill(".composer textarea", "หน้าฉันขึ้นไหม");
  await bb.page.locator(".composer form button[type=submit]").click();
  await bb.ctx.close();

  const fr = await open("ba", `${BASE}/chat/friends`);
  await expectPic(fr.page, ".person");
  await fr.ctx.close();

  const g = await open("ba", room(data().avatarGroup));
  await expect(g.page.locator(".msg", { hasText: "หน้าฉันขึ้นไหม" }).last()).toBeVisible();
  await expectPic(g.page, ".msg");
  await g.ctx.close();

  const wide = await open("ba", room(data().avatarDm), 1440);
  await expectPic(wide.page, ".room-details .member-list");
  await expectPic(wide.page, ".room-details .stack > div:first-child"); // หัวแผง (DM 1:1 = รูปคู่สนทนา)
  await wide.ctx.close();

  const call = await open("ba", room(data().avatarDm));
  await call.page.waitForSelector(".composer textarea");
  await call.page.locator(".app-top").getByRole("button", { name: "โทรเสียง" }).click();
  await expect(call.page.locator(".call-overlay")).toBeVisible();
  await expectPic(call.page, ".call-center");
  await call.page.locator(".call-btn.end").click();
  await call.ctx.close();
});

test("#avatar-fix: รายการแชท (DM = รูปอีกฝ่าย · กลุ่ม = ตัวอักษร) · แชทใหม่ · สร้างกลุ่ม · ภาพ 360/1280", async () => {
  const dmRow = (page: Page) => page.locator(`a.chatrow[href$="/c/${encodeURIComponent(data().avatarDm)}"]`);
  // bb อัปโหลดรูปที่เห็นชัด (96×96 วงกลมหน้ายิ้ม) แทนรูป 1×1 ของเทสต์ก่อน → ภาพรายงานดูออกว่าเป็นรูปจริง
  const up = await open("bb", `${BASE}/chat/settings`);
  const st = await up.page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const g = c.getContext("2d")!;
    g.fillStyle = "#1e3a8a";
    g.fillRect(0, 0, 96, 96);
    g.fillStyle = "#facc15";
    g.beginPath();
    g.arc(48, 48, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#111";
    for (const x of [36, 60]) g.fillRect(x - 4, 36, 8, 10);
    g.lineWidth = 5;
    g.beginPath();
    g.arc(48, 52, 16, 0.15 * Math.PI, 0.85 * Math.PI);
    g.stroke();
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
    const csrf = document.cookie.match(/(?:^|; )__Host-eh_csrf=([^;]+)/)?.[1] ?? document.cookie.match(/csrf[^=]*=([^;]+)/)?.[1] ?? "";
    return (await fetch("/chat/api/me/avatar", { method: "POST", headers: { "Content-Type": "image/png", "x-csrf-token": decodeURIComponent(csrf) }, body: blob })).status;
  });
  expect(st).toBe(200);
  await up.ctx.close();
  for (const width of [360, 1280]) {
    const home = await open("ba", `${BASE}/chat/home`, width);
    await expectPic(home.page, `a.chatrow[href$="/c/${encodeURIComponent(data().avatarDm)}"]`);
    await expect(dmRow(home.page).locator(".avatar-letter")).toHaveCount(0);
    const grp = home.page.locator(`a.chatrow[href$="/c/${encodeURIComponent(data().avatarGroup)}"]`);
    await expect(grp.locator(".avatar-letter")).toBeVisible(); // กลุ่ม = ตัวอักษร (ไม่ใช่รูปสมาชิกคนใดคนหนึ่ง)
    // สีโทน RRevX ฟ้า #22D3EE → เขียว #A3E635 (G 211–230) · ตัวอักษรสีกรมท่า #0A1020
    const [bg, fg] = await grp.locator(".avatar-letter").evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    expect(r >= 0x22 && r <= 0xa3 && g >= 0xd3 && g <= 0xe6 && b >= 0x35 && b <= 0xee, bg).toBe(true);
    expect(fg).toBe("rgb(10, 16, 32)");
    await home.page.screenshot({ path: `test-results/avatar-fix/chat-list-${width}.png` });
    await home.ctx.close();
  }
  const nw = await open("ba", `${BASE}/chat/new`);
  await expectPic(nw.page, ".chatlist");
  await nw.ctx.close();
  const ng = await open("ba", `${BASE}/chat/new/group`);
  await expectPic(ng.page, ".chatlist");
  await ng.ctx.close();
});

// #avatar-same-everywhere (Kelvin 23:37 · prod Samsung: แท็บเพื่อนมีรูป แท็บแชทเป็นตัวอักษร)
// ทุกจอใช้รูปจากฟังก์ชันเดียวกัน: ไม่เคยเลือก + มีรูป Google = รูปทุกจอ · กดเลือกตัวอักษรเอง = ตัวอักษรทุกจอ (รวมแท็บเพื่อน)
test("#avatar-same-everywhere: แท็บเพื่อน = รายการแชท = หัวห้อง (gp รูป Google · gl เลือกตัวอักษร) · ภาพ 360/1280", async () => {
  const LH3 = /^https:\/\/lh3\.googleusercontent\.com\/a\/e2e-gp=s96-c$/;
  const smiley = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGP4dUaUJMQwqmFUw/DVAABquNsQ/tu9OwAAAABJRU5ErkJggg==",
    "base64",
  );
  const go = async (url: string, width: number) => {
    const o = await open("ba", url, width);
    // รูป Google จริงอยู่นอกเครื่อง e2e → ตอบด้วยรูปในเครื่อง (CSP img-src อนุญาต lh3 อยู่แล้ว)
    await o.page.route("https://lh3.googleusercontent.com/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: smiley }));
    await o.page.reload();
    return o;
  };
  const gpPic = async (scope: import("@playwright/test").Locator) => {
    const img = scope.locator("img.avatar-pic").first();
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute("src", LH3);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expect(scope.locator(".avatar-letter")).toHaveCount(0);
  };
  const glLetter = async (scope: import("@playwright/test").Locator) => {
    await expect(scope.locator(".avatar-letter")).toBeVisible();
    await expect(scope.locator("img.avatar-pic")).toHaveCount(0);
  };
  for (const width of [360, 1280]) {
    const fr = await go(`${BASE}/chat/friends`, width);
    await gpPic(fr.page.locator(".person", { hasText: "Gpic" }).first());
    await glLetter(fr.page.locator(".person", { hasText: "Lchose" }).first());
    await fr.page.screenshot({ path: `test-results/avatar-fix/friends-${width}.png` });
    await fr.ctx.close();
    const home = await go(`${BASE}/chat/home`, width);
    await gpPic(home.page.locator(`a.chatrow[href$="/c/${encodeURIComponent(data().avatarGpDm)}"]`));
    await glLetter(home.page.locator(`a.chatrow[href$="/c/${encodeURIComponent(data().avatarGlDm)}"]`));
    await home.page.screenshot({ path: `test-results/avatar-fix/chats-${width}.png` });
    await home.ctx.close();
  }
  const rm = await go(room(data().avatarGpDm), 384);
  await gpPic(rm.page.locator("header.app-top").first());
  await rm.ctx.close();
  const rl = await go(room(data().avatarGlDm), 384);
  await glLetter(rl.page.locator("header.app-top").first());
  await rl.ctx.close();
});

test("ช่องพิมพ์: ปุ่มกล้อง → เมนู ถ่ายรูป (capture) / เลือกจากคลัง · คลิป = ไฟล์", async () => {
  const { ctx, page } = await open("ba", room(data().avatarDm));
  await page.waitForSelector(".composer textarea");
  const btn = page.locator("[data-testid=attach-btn]");
  await expect(btn.locator("[data-icon]")).toHaveAttribute("data-icon", "camera-phone");
  await btn.click();
  const menu = page.locator("[data-testid=attach-menu]");
  await expect(menu).toBeVisible();
  for (const item of await menu.getByRole("menuitem").all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const [cam] = await Promise.all([page.waitForEvent("filechooser"), menu.getByRole("menuitem", { name: "ถ่ายรูป" }).click()]);
  expect(await cam.element().getAttribute("capture")).toBe("environment");
  await expect(menu).toBeHidden();
  await btn.click();
  const [lib] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("menuitem", { name: "เลือกจากคลังรูป" }).click()]);
  expect(await lib.element().getAttribute("capture")).toBeNull();
  expect(await lib.element().getAttribute("accept")).toContain("image/png");
  await lib.setFiles({ name: "pic.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator(".bubble img").last()).toBeVisible({ timeout: 15_000 });
  // #chat-composer-plus: คลิป (ไฟล์) ย้ายเข้าแผ่น + แล้ว
  await page.locator("[data-testid=plus-btn]").click();
  await expect(page.locator("[data-testid=plus-file] [data-icon]")).toHaveAttribute("data-icon", "file-text");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("plus-sheet")).toHaveCount(0);
  await ctx.close();
});

test("สายกลุ่ม: ไอคอนกล้อง = สถานะตอนนี้ (ปิด = video-off · เปิด = video-call) แบบเดียวกับ 1:1", async () => {
  const { ctx, page } = await open("ba", room(data().avatarGroup));
  await page.route("**/api/calls/voice/publish", (r) => r.fulfill({ json: { answer: { type: "answer", sdp: "MOCK" } } }));
  await page.evaluate(() => {
    const proto = RTCPeerConnection.prototype as unknown as { setRemoteDescription: (d?: RTCSessionDescriptionInit) => Promise<void> };
    const orig = proto.setRemoteDescription;
    proto.setRemoteDescription = function (this: RTCPeerConnection, d?: RTCSessionDescriptionInit) {
      return d?.sdp === "MOCK" ? Promise.resolve() : orig.call(this, d);
    };
  });
  await page.waitForSelector(".composer textarea");
  await page.locator(".app-top").getByRole("button", { name: "โทรกลุ่ม" }).click();
  const cam = page.locator(".voice [data-testid=call-cam]");
  await expect(cam).toBeVisible({ timeout: 10_000 });
  await expect(cam).toHaveAttribute("aria-pressed", "false");
  await expect(cam.locator("[data-icon]")).toHaveAttribute("data-icon", "video-off");
  await cam.click();
  await expect(cam).toHaveAttribute("aria-pressed", "true");
  await expect(cam.locator("[data-icon]")).toHaveAttribute("data-icon", "video-call");
  await cam.click();
  await expect(cam.locator("[data-icon]")).toHaveAttribute("data-icon", "video-off");
  await ctx.close();
});
