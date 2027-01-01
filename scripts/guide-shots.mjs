// ถ่ายรูปคู่มือ (#esport-guide) — 384px ทุกภาษา จากข้อมูลสมมติเท่านั้น → public/guide/<locale>/<topic>-<n>.webp
// ใช้ (DB ว่างแยกต่างหาก ไม่ปนข้อมูลจริง):
//   pnpm build:cf
//   node scripts/wrangler-local.mjs   (ตัด ai binding · ใช้ AI_MOCK)
//   D=$(mktemp -d); npx wrangler d1 migrations apply esport-hub --local --config wrangler.local.jsonc --persist-to $D
//   DEV_EMAIL_ECHO=1 ต้องอยู่ใน .dev.vars · npx wrangler dev --config wrangler.local.jsonc --port 8787 --persist-to $D &
//   node scripts/guide-shots.mjs            (GUIDE_BASE=http://localhost:8787)
// รันใหม่ได้ทุกครั้งที่ UI เปลี่ยน · QR/ลิงก์ในรูปถูกเบลอ/แทนด้วยลิงก์ตัวอย่าง
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

// playwright ติดตั้งไว้ระดับเครื่อง (ไม่ใส่ใน dependencies) → require ผ่าน NODE_PATH
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.GUIDE_BASE ?? "http://localhost:8787";
const LOCALES = (process.env.GUIDE_LOCALES ?? "th,en,zh-Hans,ko,lo,vi").split(","); // GUIDE_LOCALES=vi = ถ่ายเฉพาะภาษาที่เพิ่ม
const VIEW = { width: 384, height: 830 };
const TMP = mkdtempSync(join(tmpdir(), "guide-"));
const HL = "outline: 4px solid #ff3b30 !important; outline-offset: 3px !important; border-radius: 10px;";

async function signup(b, who, name) {
  const ctx = await b.newContext({ viewport: VIEW });
  const p = await ctx.newPage();
  p.on("dialog", (d) => d.accept());
  await p.goto(`${BASE}/login`);
  await p.fill("input[type=email]", `${who}@example.com`);
  await p.click("form button.btn-primary");
  await p.goto(await p.locator('a[href*="/api/auth/email/verify"]').getAttribute("href"));
  // #arena-no-age-step-ก: ฟอร์มไม่มีวันเกิด/ช่องติ๊กแล้ว (บรรทัดยืนยันอายุใต้ปุ่ม) — เหมือน e2e/global-setup.ts
  await p.waitForSelector("input[name=username]");
  await p.fill("input[name=username]", who);
  const dn = p.locator("input[name=display_name]");
  if (await dn.count()) await dn.fill(name);
  await p.click("form button.btn-primary");
  await p.waitForURL("**/home");
  // บัญชีสมมติเป็นผู้ใหญ่ (DM/กลุ่ม/ค้นหา) → วันเกิดผ่าน API เดิม (ไม่มีวันเกิด = ผู้เยาว์ ทำกลุ่มกับคนแปลกหน้าไม่ได้)
  await api(p, "/api/me/onboarding", { birth_date: "1998-04-10", country_zone: "th", username: who });
  return { ctx, p };
}
// basePath (/chat): GUIDE_BASE=http://localhost:8787/chat → API อยู่ใต้ /chat/api เดียวกัน
const API_PREFIX = new URL(BASE).pathname.replace(/\/$/, "");
const api = (p, path, body, method = "POST") =>
  p.evaluate(
    async ([path, body, method]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path, { method, headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" }, body: body ? JSON.stringify(body) : undefined });
      return r.json();
    },
    [API_PREFIX + path, body, method],
  );
async function say(p, room, text) {
  await p.goto(`${BASE}/c/${encodeURIComponent(room)}`);
  await p.waitForSelector(".composer textarea").catch(async (e) => {
    await p.screenshot({ path: process.env.DBG_SHOT ?? "/dev/null" });
    console.log("DBG-URL", p.url());
    throw e;
  });
  await p.fill(".composer textarea", text);
  await p.keyboard.press("Enter");
  await p.waitForSelector(`.bubble:has-text("${text}")`);
}
const fireInstall = (p) =>
  p.evaluate(() => {
    const e = new Event("beforeinstallprompt");
    e.prompt = () => Promise.resolve();
    e.userChoice = new Promise(() => {});
    window.dispatchEvent(e);
  });

/** ผู้ช่วย AI (#esport-ai-media): แถวปักหมุด · ไมค์/แนบไฟล์ · ปุ่มวิดีโอคอล */
async function assistantShots(p, L) {
  await p.goto(`${BASE}/home`); // หน้าแรกหลังเปลี่ยนภาษายังเป็นภาษาก่อน (cookie lang ตั้งระหว่างโหลด) → โหลดซ้ำ
  await p.goto(`${BASE}/home?guide=${L}`);
  await shot(p, L, "assistant-1", "[data-testid=support-row]");
  if (ONLY === "home") return;
  await p.goto(`${BASE}/support?guide=${L}`);
  // #ai-composer-same: ห้อง AI ใช้ช่องพิมพ์เดียวกับแชท (ไม่มี attach-toggle) · แจ้งเตือนครั้งแรก = กดรับทราบ
  const notice = p.locator('[data-testid="support-notice"] button.btn-primary');
  if (await notice.count()) await notice.click();
  await p.waitForSelector(".composer textarea");
  await shot(p, L, "assistant-2", ".composer form");
  await shot(p, L, "assistant-3", "[data-testid=asst-call]");
}
/** ติดตั้งแอป (พื้นหลังเห็นรายการแชท) */
async function installShots(p, ios, L) {
  await p.goto(`${BASE}/home`);
  await p.evaluate(() => { try { localStorage.removeItem("install-banner-dismissed-at"); } catch {} });
  await p.reload();
  await fireInstall(p);
  await shot(p, L, "install-1", ".install-banner button.primary");
  const ip = await ios.newPage();
  await ip.goto(`${BASE}/home`);
  await ip.waitForTimeout(600); // รอบแรก = หน้าที่เก็บไว้ (ภาษาก่อนหน้า) → เปิดซ้ำ
  await ip.goto(`${BASE}/home`);
  await ip.click(".install-banner button.primary");
  await shot(ip, L, "install-2", ".install-steps");
  await ip.close();
}
// GUIDE_ONLY=assistant = ถ่ายเฉพาะหัวข้อผู้ช่วย AI · GUIDE_ONLY=home = เฉพาะรูปที่เห็นแถวผู้ช่วยในรายการแชท (install-1, install-2, assistant-1)
const ONLY = process.env.GUIDE_ONLY;

/** ไฮไลต์ + เบลอ QR/แทนลิงก์จริง แล้วถ่าย → webp */
async function shot(p, locale, name, sel) {
  const lang = await p.evaluate(() => document.documentElement.lang);
  if (lang !== locale) throw new Error(`${locale}/${name}: หน้านี้เป็นภาษา ${lang}`);
  await p.addStyleTag({ content: `.qr{filter:blur(7px)} .install-icon{visibility:visible}` });
  await p.evaluate(() => document.querySelectorAll("code").forEach((c) => /\/f\//.test(c.textContent ?? "") && (c.textContent = "https://arena.aaiixz.com/f/xxxxxxxx")));
  // ล้างไฮไลต์ของรูปก่อนหน้า (หน้าเดียวกัน)
  await p.evaluate(() => document.querySelectorAll("[data-guide-hl]").forEach((e) => (e.removeAttribute("data-guide-hl"), (e.style.outline = ""))));
  if (sel) {
    const el = typeof sel === "string" ? p.locator(sel).first() : sel;
    await el.waitFor({ timeout: 8000 });
    await el.evaluate((e, hl) => {
      e.setAttribute("data-guide-hl", "1");
      e.setAttribute("style", `${e.getAttribute("style") ?? ""};${hl}`);
      e.scrollIntoView({ block: "center" });
    }, HL);
  }
  await p.waitForTimeout(250);
  const png = join(TMP, `${locale}-${name}.png`);
  await p.screenshot({ path: png });
  const dir = join("public", "guide", locale);
  mkdirSync(dir, { recursive: true });
  // PNG → WebP ≤ ~60KB (ลดคุณภาพจนผ่าน)
  execFileSync("python3", ["-I", "-c", `
import sys,io
from PIL import Image
im=Image.open(sys.argv[1]).convert("RGB")
for q in (72,62,52,42,34):
    b=io.BytesIO(); im.save(b,"WEBP",quality=q,method=6)
    if b.tell()<=60000: break
open(sys.argv[2],"wb").write(b.getvalue())
`, png, join(dir, `${name}.webp`)]);
}

(async () => {
  const b = await chromium.launch();
  // ───── ข้อมูลสมมติ ─────
  const nok = await signup(b, "nok_demo", "Nok");
  const ton = await signup(b, "ton_demo", "Ton");
  const mint = await signup(b, "mint_demo", "Mint");
  await signup(b, "fah_demo", "Fah");
  const pim = await signup(b, "pim_demo", "Pim");
  const token = (await api(nok.p, "/api/friends", null, "GET")).link.token;
  for (const x of [ton, mint]) await api(x.p, "/api/friends/requests", { token });
  for (const r of (await api(nok.p, "/api/friends", null, "GET")).requests.incoming) await api(nok.p, `/api/friends/requests/${r.request_id}/accept`, {});
  // ลิงก์ = เป็นเพื่อนทันที → คำขอค้างต้องส่งด้วย user_id
  await api(pim.p, "/api/friends/requests", { user_id: (await api(nok.p, "/api/me", null, "GET")).id }); // ค้างไว้ = คำขอเข้า
  const tonId = (await api(ton.p, "/api/me", null, "GET")).id;
  const mintId = (await api(mint.p, "/api/me", null, "GET")).id;
  const dmTon = `dm:${(await api(nok.p, "/api/dms", { user_id: tonId })).id}`;
  await say(ton.p, dmTon, "Hi! 👋");
  await say(nok.p, dmTon, "Dinner at 8 PM?");
  await say(ton.p, dmTon, "OK 👍");
  const grp = await api(nok.p, "/api/dms/group", { user_ids: [tonId, mintId], name: "Weekend" });
  await say(mint.p, `dm:${grp.id}`, "Hi all!");
  const logged = await b.newContext({ viewport: VIEW });
  const anon = await logged.newPage();
  const ios = await b.newContext({ viewport: VIEW, userAgent: devices["iPhone 13"].userAgent });
  await ios.addCookies(await nok.ctx.cookies());

  for (const L of LOCALES) {
    for (const c of [nok.ctx, logged, ios]) await c.addCookies([{ name: "lang", value: L, url: BASE }]);
    const p = nok.p;
    if (L === LOCALES[0]) await api(p, "/api/support/notice", {});
    // ถ่ายเฉพาะผู้ช่วย: เปิดห้องก่อน 1 ครั้ง รายการแชทจะได้ไม่มีเลขยังไม่อ่านค้าง
    if (ONLY && L === LOCALES[0])
      for (const r of [dmTon, `dm:${grp.id}`]) {
        await p.goto(`${BASE}/c/${encodeURIComponent(r)}`);
        await p.waitForSelector(".bubble");
        await p.waitForTimeout(800);
      }
    if (ONLY) {
      if (ONLY === "home") await installShots(p, ios, L);
      await assistantShots(p, L);
      console.log(`guide shots (${ONLY}): ${L} ✓`);
      continue;
    }
    // สมัคร / ล็อกอิน
    await anon.goto(`${BASE}/login`);
    await shot(anon, L, "login-1", 'a[href*="/api/auth/google/start"]');
    await anon.fill("input[type=email]", "you@example.com");
    await shot(anon, L, "login-2", "form button.btn-primary");
    await installShots(p, ios, L);
    // เพื่อน
    await p.goto(`${BASE}/friends`);
    await p.waitForTimeout(600); // ครั้งแรกอาจเป็นหน้าที่ service worker เตรียมไว้ก่อนมีเพื่อน → เปิดซ้ำได้หน้าล่าสุด
    await p.goto(`${BASE}/friends`);
    await p.locator(".friend-row, .person").first().waitFor();
    await shot(p, L, "friends-1", "[data-testid=add-friend-btn]");
    await p.goto(`${BASE}/friends/add`);
    await p.fill("input[type=search]", "fah");
    await p.waitForSelector(".person");
    await shot(p, L, "friends-2", ".person button.primary");
    await p.goto(`${BASE}/friends`);
    await shot(p, L, "friends-3", ".person button.primary");
    // แชท
    await p.goto(`${BASE}/c/${encodeURIComponent(dmTon)}`);
    await p.waitForSelector(".bubble");
    await shot(p, L, "chat-1", ".composer form");
    await p.locator(".composer form button:has(svg[data-icon^=sticker])").click();
    await p.locator(".stk-tabs button", { hasText: "Hype" }).click(); // #esport-anim-stickers
    await shot(p, L, "chat-2", ".stk-grid");
    // กลุ่ม
    await p.goto(`${BASE}/new`);
    await shot(p, L, "group-1", 'a[href$="/new/group"]');
    await p.goto(`${BASE}/new/group`);
    await p.fill('input[maxlength="60"]', "Weekend");
    for (const box of (await p.locator("input[type=checkbox]").all()).slice(0, 2)) await box.check();
    await shot(p, L, "group-2", "form button.btn-primary");
    // โทร
    await p.goto(`${BASE}/c/${encodeURIComponent(dmTon)}`);
    await shot(p, L, "calls-1", ".chat header button:has(svg[data-icon^=phone])");
    await p.goto(`${BASE}/c/${encodeURIComponent(`dm:${grp.id}`)}`);
    await shot(p, L, "calls-2", ".chat header button:has(svg[data-icon^=phone])");
    // ภาษา/โซน
    await p.goto(`${BASE}/settings/language`);
    await shot(p, L, "language-1", ".lang-wide select");
    // ความปลอดภัย
    await p.goto(`${BASE}/c/${encodeURIComponent(dmTon)}`);
    await p.locator(".chat header .menu button").first().click();
    await shot(p, L, "safety-1", ".menu-pop");
    await p.goto(`${BASE}/u/${tonId}`);
    await shot(p, L, "safety-2", p.locator("main .stack").filter({ has: p.locator("button.btn") }).last());
    // ข้อมูล
    await p.goto(`${BASE}/settings/account`);
    await shot(p, L, "data-1", "[data-guide=download]");
    await assistantShots(p, L);
    console.log(`guide shots: ${L} ✓`);
  }
  await b.close();
  rmSync(TMP, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
