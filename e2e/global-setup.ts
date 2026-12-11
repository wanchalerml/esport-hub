/** ข้อมูลสมมติสำหรับ E2E (DB ว่างใน .e2e/) — ผู้ใช้ 3 คน + เพื่อน + DM + กลุ่ม + เซิร์ฟเวอร์ + แอดมิน + คนยังไม่ onboard */
import { execFileSync } from "node:child_process";
import { localSql } from "./local-d1";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "@playwright/test";

const BASE = "https://localhost:8790";
export const STATE = ".e2e/state";

async function login(b: Browser, who: string) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.fill("input[type=email]", `${who}@example.com`);
  await p.click("form button.btn-primary");
  await p.goto((await p.locator('a[href*="/chat/api/auth/email/verify"]').getAttribute("href"))!);
  return p;
}
async function signup(b: Browser, who: string, name: string) {
  const p = await login(b, who);
  // #arena-no-age-step-ก: ฟอร์มไม่มีวันเกิด/ช่องติ๊กแล้ว (บรรทัดยืนยันอายุใต้ปุ่ม)
  await p.fill("input[name=username]", who);
  const dn = p.locator("input[name=display_name]");
  if (await dn.count()) await dn.fill(name);
  await p.click("form button.btn-primary");
  await p.waitForURL("**/home");
  // บัญชีทดสอบส่วนใหญ่เป็นผู้ใหญ่ (เทสต์ DM/ค้นหา/โทร P2P) → ใส่วันเกิดผ่าน API เดิม (ตั้งได้ครั้งเดียว)
  await api(p, "/chat/api/me/onboarding", { birth_date: "1998-04-10", country_zone: "th", username: who });
  return p;
}
function api<T = any>(p: Page, path: string, body?: unknown, method = "POST"): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return p.evaluate(
    async ([path, body, method]) => {
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const r = await fetch(path as string, {
        method: method as string,
        headers: { "Content-Type": "application/json", "x-csrf-token": m ? decodeURIComponent(m[1]) : "" },
        body: body ? JSON.stringify(body) : undefined,
      });
      return r.json();
    },
    [path, body, method] as const,
  );
}

/**
 * #e2e-timing-fix: nav.js ตัวจริงของ shell = ดึงครั้งเดียวต่อรอบ แล้วทุกเทสใช้ไฟล์เดียวกัน (ARENA_NAV_JS)
 * เดิมแต่ละเทสดึงจาก preview ของ superapp เอง — preview ถูก deploy ทับตาม PR ของ superapp → รอบเดียวกันได้คนละรุ่น
 * = เทสพังคนละตัวทุกรอบโดยโค้ดแชทไม่เปลี่ยน · ค่าเริ่ม = production (เปลี่ยนเมื่อ superapp ปล่อยจริงเท่านั้น)
 * ARENA_NAV_URL ตั้งเองได้ (เช่นทดสอบรุ่น preview ก่อนปล่อย) · ARENA_NAV_JS ตั้งไว้แล้ว = ใช้ไฟล์นั้น
 */
async function pinRealNav() {
  if (process.env.ARENA_NAV_JS) return;
  const url = process.env.ARENA_NAV_URL ?? "https://app.aaiixz.com/_shell/nav.js";
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const js = await r.text();
    const file = `${STATE}/nav.js`;
    writeFileSync(file, js);
    process.env.ARENA_NAV_JS = file;
    console.log(`[real-nav] ${url} sha256=${createHash("sha256").update(js).digest("hex").slice(0, 12)} bytes=${js.length}`);
  } catch (e) {
    console.log(`[real-nav] ${url} ดึงไม่ได้ (${(e as Error).message}) → เทสที่ใช้ nav.js ตัวจริงจะข้าม`);
    process.env.ARENA_NAV_JS = "";
    process.env.ARENA_NAV_URL = "about:blank";
  }
}

export default async function setup() {
  mkdirSync(STATE, { recursive: true });
  await pinRealNav();
  const b = await chromium.launch();
  const nok = await signup(b, "e2e_nok", "Nok");
  const ton = await signup(b, "e2e_ton", "Ton");
  const mint = await signup(b, "e2e_mint", "Mint");
  const token = (await api(nok, "/chat/api/friends", null, "GET")).link.token;
  for (const x of [ton, mint]) await api(x, "/chat/api/friends/requests", { token });
  for (const r of (await api(nok, "/chat/api/friends", null, "GET")).requests.incoming) await api(nok, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const tonId = (await api(ton, "/chat/api/me", null, "GET")).id;
  const mintId = (await api(mint, "/chat/api/me", null, "GET")).id;
  const nokId = (await api(nok, "/chat/api/me", null, "GET")).id;
  const dm = `dm:${(await api(nok, "/chat/api/dms", { user_id: tonId })).id}`;
  // คู่แยกสำหรับทดสอบโทร (#esport-call-offline) — ไม่ชนกับเทสต์อื่นที่เปิด DM nok↔ton อยู่พร้อมกัน
  const tonToken = (await api(ton, "/chat/api/friends", null, "GET")).link.token;
  await api(mint, "/chat/api/friends/requests", { token: tonToken });
  for (const r of (await api(ton, "/chat/api/friends", null, "GET")).requests.incoming) await api(ton, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const callDm = `dm:${(await api(ton, "/chat/api/dms", { user_id: mintId })).id}`;
  // คู่แยกสำหรับวัดคุณภาพสาย (#esport-call-quality) — ไม่ชนกับ call-ring ที่โทรคู่ ton↔mint พร้อมกัน
  const qa = await signup(b, "e2e_qa", "QA");
  const qb = await signup(b, "e2e_qb", "QB");
  const qaToken = (await api(qa, "/chat/api/friends", null, "GET")).link.token;
  await api(qb, "/chat/api/friends/requests", { token: qaToken });
  for (const r of (await api(qa, "/chat/api/friends", null, "GET")).requests.incoming) await api(qa, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const qbId = (await api(qb, "/chat/api/me", null, "GET")).id;
  const qaId = (await api(qa, "/chat/api/me", null, "GET")).id; // ส่งไฟล์/เสียงได้ (ไม่ใช่บัญชีใหม่) — wa-mode ข้อ 3
  const qualityDm = `dm:${(await api(qa, "/chat/api/dms", { user_id: qbId })).id}`;
  await qa.context().storageState({ path: `${STATE}/qa.json` });
  await qb.context().storageState({ path: `${STATE}/qb.json` });
  // ผู้ช่วย AI แนบไฟล์/วิดีโอคอล (#esport-ai-media) — บัญชีแยก ไม่ชนเพดานรายวันกับ ai-voice/ai-assistant
  // คู่/กลุ่มแยกสำหรับปุ่มลำโพง (#esport-call-speaker) — ไม่ชนกับ call-ring/realtime ที่โทร ton↔mint และกลุ่ม Squad พร้อมกัน
  const sa = await signup(b, "e2e_sa", "SA");
  const sb = await signup(b, "e2e_sb", "SB");
  const sc = await signup(b, "e2e_sc", "SC");
  const saToken = (await api(sa, "/chat/api/friends", null, "GET")).link.token;
  for (const x of [sb, sc]) await api(x, "/chat/api/friends/requests", { token: saToken });
  for (const r of (await api(sa, "/chat/api/friends", null, "GET")).requests.incoming) await api(sa, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const sbId = (await api(sb, "/chat/api/me", null, "GET")).id;
  const scId = (await api(sc, "/chat/api/me", null, "GET")).id;
  const speakerDm = `dm:${(await api(sa, "/chat/api/dms", { user_id: sbId })).id}`;
  const speakerGroup = `dm:${(await api(sa, "/chat/api/dms/group", { user_ids: [sbId, scId], name: "Speakers" })).id}`;
  for (const [x, n] of [[sa, "sa"], [sb, "sb"], [sc, "sc"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // คู่แยกสำหรับเสียงข้อความในแอป (#arena-call-push)
  const pa = await signup(b, "e2e_pa", "PA");
  const pb = await signup(b, "e2e_pb", "PB");
  await api(pb, "/chat/api/friends/requests", { token: (await api(pa, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(pa, "/chat/api/friends", null, "GET")).requests.incoming) await api(pa, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const pushDm = `dm:${(await api(pa, "/chat/api/dms", { user_id: (await api(pb, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[pa, "pa"], [pb, "pb"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // บัญชีแยกสำหรับเทสเปลี่ยนภาษาบนหัว shell (#arena-top-chat) — เปลี่ยน ui_locale ในโปรไฟล์ ไม่ให้ชนเทสอื่นที่ใช้ nok (คาดหวังภาษาไทย)
  const lg = await signup(b, "e2e_lang", "Lang");
  await lg.context().storageState({ path: `${STATE}/lang.json` });
  // บัญชีแยกสำหรับลิงก์เชิญ (#arena-invite-autofriend): เจ้าของลิงก์ + คนมีบัญชีอยู่แล้ว (ไม่ชนเพื่อนของ nok/ton)
  for (const [w, n] of [["e2e_invowner", "Owner"], ["e2e_invold", "Oldie"]] as const) {
    const x = await signup(b, w, n);
    await x.context().storageState({ path: `${STATE}/${w.slice(4)}.json` });
  }
  // #chat-buttons-check: คู่/กลุ่มแยก (bb มีรูปอัปโหลด) — ไม่ชนสายของ sa/sb ที่ call-speaker โทรพร้อมกัน
  const ba = await signup(b, "e2e_ba", "BA");
  const bb = await signup(b, "e2e_bb", "BB");
  const bc = await signup(b, "e2e_bc", "BC");
  const baToken = (await api(ba, "/chat/api/friends", null, "GET")).link.token;
  for (const x of [bb, bc]) await api(x, "/chat/api/friends/requests", { token: baToken });
  for (const r of (await api(ba, "/chat/api/friends", null, "GET")).requests.incoming) await api(ba, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const bbId = (await api(bb, "/chat/api/me", null, "GET")).id;
  const baId = (await api(ba, "/chat/api/me", null, "GET")).id; // ส่งรูปใน DM ได้ (บัญชีเก่า > 24 ชม. · ตั้งด้านล่าง)
  const bcId = (await api(bc, "/chat/api/me", null, "GET")).id;
  const avatarDm = `dm:${(await api(ba, "/chat/api/dms", { user_id: bbId })).id}`;
  const avatarGroup = `dm:${(await api(ba, "/chat/api/dms/group", { user_ids: [bbId, bcId], name: "Faces" })).id}`;
  for (const [x, n] of [[ba, "ba"], [bb, "bb"], [bc, "bc"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #avatar-same-everywhere: เพื่อนของ ba ที่มีรูป Google — gp ไม่เคยเลือกรูปแบบ (avatar_mode_set = 0) · gl กดเลือกตัวอักษรเอง
  // รูป Google มาจาก SSO (ทดสอบใน test/sso.test.ts) → ที่นี่ใส่ avatar_url ตรงใน D1 ของ e2e แทน (เครื่อง/CI เท่านั้น)
  const gp = await signup(b, "e2e_avg", "Gpic");
  const gl = await signup(b, "e2e_avl", "Lchose");
  for (const x of [gp, gl]) await api(x, "/chat/api/friends/requests", { token: baToken });
  for (const r of (await api(ba, "/chat/api/friends", null, "GET")).requests.incoming) await api(ba, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const gpId = (await api(gp, "/chat/api/me", null, "GET")).id as string;
  const glId = (await api(gl, "/chat/api/me", null, "GET")).id as string;
  for (const [id, n] of [[gpId, "gp"], [glId, "gl"]]) localSql(`UPDATE profiles SET avatar_url = 'https://lh3.googleusercontent.com/a/e2e-${n}=s96-c', avatar_mode_set = 0 WHERE id = '${id.replace(/[^A-Za-z0-9-]/g, "")}'`);
  await api(gl, "/chat/api/me/avatar-mode", { mode: "letter" }, "PUT");
  const avatarGpDm = `dm:${(await api(ba, "/chat/api/dms", { user_id: gpId })).id}`;
  const avatarGlDm = `dm:${(await api(ba, "/chat/api/dms", { user_id: glId })).id}`;
  // #no-24h-limit: คู่บัญชีที่เพิ่งสมัคร (ไม่ย้อนอายุ) — ส่งรูป/ไฟล์/เสียงได้ทันที
  const n1 = await signup(b, "e2e_n1", "N1");
  const n2 = await signup(b, "e2e_n2", "N2");
  await api(n2, "/chat/api/friends/requests", { token: (await api(n1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(n1, "/chat/api/friends", null, "GET")).requests.incoming) await api(n1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const freshDm = `dm:${(await api(n1, "/chat/api/dms", { user_id: (await api(n2, "/chat/api/me", null, "GET")).id })).id}`;
  await n1.context().storageState({ path: `${STATE}/n1.json` });
  // #chat-composer-plus: บัญชีแยกต่อเบราว์เซอร์ (นับปุ่มใช้บ่อยต่อบัญชี) + เซิร์ฟเวอร์ของตัวเอง (ห้องให้ส่งตำแหน่ง)
  const composer: Record<string, string> = {};
  for (const br of ["chromium", "webkit", "firefox"]) {
    const x = await signup(b, `e2e_cp_${br.slice(0, 2)}`, `CP ${br}`);
    const srv = await api(x, "/chat/api/servers", { name: `CP ${br}`, country_zone: "la", is_discoverable: false });
    composer[br] = `channel:${(await api(x, `/chat/api/servers/${srv.id}/channels`, null, "GET"))[0].id}`;
    await x.context().storageState({ path: `${STATE}/cp-${br}.json` });
  }
  // #chat-pin: บัญชีแยกต่อเบราว์เซอร์ (หมุดเป็นของบัญชี — chromium/webkit/firefox รันพร้อมกันไม่ชนกัน) · เป็นเพื่อนกันสามคน + กลุ่ม + เซิร์ฟเวอร์ของตัวเอง
  const pins = [] as Page[];
  for (const br of ["chromium", "webkit", "firefox"]) pins.push(await signup(b, `e2e_pin_${br.slice(0, 2)}`, `Pin ${br}`));
  const pinIds = [] as string[];
  for (const x of pins) pinIds.push((await api(x, "/chat/api/me", null, "GET")).id);
  const pin0Token = (await api(pins[0], "/chat/api/friends", null, "GET")).link.token;
  for (const x of pins.slice(1)) await api(x, "/chat/api/friends/requests", { token: pin0Token });
  for (const r of (await api(pins[0], "/chat/api/friends", null, "GET")).requests.incoming) await api(pins[0], `/chat/api/friends/requests/${r.request_id}/accept`, {});
  await api(pins[2], "/chat/api/friends/requests", { token: (await api(pins[1], "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(pins[1], "/chat/api/friends", null, "GET")).requests.incoming) await api(pins[1], `/chat/api/friends/requests/${r.request_id}/accept`, {});
  for (const [i, br] of ["chromium", "webkit", "firefox"].entries()) {
    const others = pinIds.filter((_, j) => j !== i);
    for (const o of others) await api(pins[i], "/chat/api/dms", { user_id: o });
    await api(pins[i], "/chat/api/dms/group", { user_ids: others, name: `Pin group ${br}` });
    await api(pins[i], "/chat/api/servers", { name: `Pin server ${br}`, country_zone: "th", is_discoverable: false });
    await pins[i].context().storageState({ path: `${STATE}/pin-${br}.json` });
  }
  // #e2e-flaky-fix: ตัวเลือกเกม — บัญชีแยกต่อเบราว์เซอร์ (เกมโปรดเป็นของบัญชี · 3 เบราว์เซอร์รันพร้อมกัน)
  for (const br of ["chromium", "webkit", "firefox"]) {
    const g = await signup(b, `e2e_gp_${br.slice(0, 2)}`, `GP ${br}`);
    await g.context().storageState({ path: `${STATE}/gp-${br}.json` });
  }
  const qc = await signup(b, "e2e_qc", "QC");
  await qc.context().storageState({ path: `${STATE}/qc.json` });
  const group = `dm:${(await api(nok, "/chat/api/dms/group", { user_ids: [tonId, mintId], name: "Squad" })).id}`;
  const srv = await api(nok, "/chat/api/servers", { name: "Arena Fans", country_zone: "th", is_discoverable: true });
  const ch = (await api(nok, `/chat/api/servers/${srv.id}/channels`, null, "GET"))[0];
  // ข้อความยาวไว้ทดสอบการตัดบรรทัด
  await nok.goto(`${BASE}/c/${encodeURIComponent(dm)}`);
  await nok.waitForSelector(".composer textarea");
  for (const t of ["GG! 🎮", "https://arena.aaiixz.com/" + "a".repeat(120), "ข้อความยาวมาก ".repeat(30)]) {
    await nok.fill(".composer textarea", t);
    await nok.locator(".composer form button[type=submit]").click();
  }
  await nok.waitForSelector(".bubble");
  // แอดมิน = nok · nok/ton เป็นบัญชีเก่า > 24 ชม. (ส่งไฟล์ได้ · #esport-files) (D1 local ไฟล์เดียวกับ wrangler dev)
  execFileSync("npx", ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--command", `INSERT OR IGNORE INTO app_admins (user_id, created_at) VALUES ('${nokId}', 0); UPDATE users SET created_at = created_at - 172800000 WHERE id IN ('${nokId}', '${tonId}', '${qaId}', '${baId}')`], { stdio: "ignore" });
  await nok.context().storageState({ path: `${STATE}/nok.json` });
  await ton.context().storageState({ path: `${STATE}/ton.json` });
  await mint.context().storageState({ path: `${STATE}/mint.json` });
  // #presence-status: ต่อเบราว์เซอร์ (สถานะ/การซ่อนเป็นของบัญชี) — A↔B เพื่อนผู้ใหญ่ + DM · C = วัยรุ่น (ค่าเริ่มซ่อน) เพื่อนของ A · กลุ่ม A+B+C
  const presence: Record<string, { dm: string; group: string; a: string; b: string; c: string }> = {};
  const teenIds: string[] = [];
  for (const br of ["chromium", "webkit", "firefox"]) {
    const x = br.slice(0, 2);
    const pa = await signup(b, `e2e_pra_${x}`, `Pres A ${br}`);
    const pb = await signup(b, `e2e_prb_${x}`, `Pres B ${br}`);
    const pc = await signup(b, `e2e_prc_${x}`, `Pres Teen ${br}`);
    const aTok = (await api(pa, "/chat/api/friends", null, "GET")).link.token;
    for (const y of [pb, pc]) await api(y, "/chat/api/friends/requests", { token: aTok });
    for (const r of (await api(pa, "/chat/api/friends", null, "GET")).requests.incoming) await api(pa, `/chat/api/friends/requests/${r.request_id}/accept`, {});
    const [aId, bId, cId] = [await api(pa, "/chat/api/me", null, "GET"), await api(pb, "/chat/api/me", null, "GET"), await api(pc, "/chat/api/me", null, "GET")].map((m) => m.id as string);
    const dmRoom = `dm:${(await api(pa, "/chat/api/dms", { user_id: bId })).id}`;
    const groupRoom = `dm:${(await api(pa, "/chat/api/dms/group", { user_ids: [bId, cId], name: `Presence ${br}` })).id}`;
    for (const [y, n] of [[pa, "a"], [pb, "b"], [pc, "c"]] as const) await y.context().storageState({ path: `${STATE}/pr${n}-${br}.json` });
    presence[br] = { dm: dmRoom, group: groupRoom, a: aId, b: bId, c: cId };
    teenIds.push(cId);
  }
  // วัยรุ่น 15 ปี โซนลาว (ไม่ต้องรอผู้ปกครอง) — ตั้งหลังเป็นเพื่อน/เข้ากลุ่มแล้ว
  const teenBirth = new Date(Date.now() - 15.5 * 365.25 * 864e5).toISOString().slice(0, 10);
  execFileSync("npx", ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--command", `UPDATE profiles SET birth_date = '${teenBirth}', age_group = 'teen', country_zone = 'la' WHERE id IN (${teenIds.map((x) => `'${x}'`).join(",")})`], { stdio: "ignore" });
  // ยังไม่ onboard
  const fresh = await login(b, "e2e_new");
  await fresh.waitForURL("**/onboarding**");
  await fresh.context().storageState({ path: `${STATE}/new.json` });
  writeFileSync(`${STATE}/data.json`, JSON.stringify({ dm, pushDm, callDm, qualityDm, speakerDm, speakerGroup, avatarDm, avatarGroup, avatarGpDm, avatarGlDm, freshDm, composer, group, channel: ch?.id ? `channel:${ch.id}` : null, server: srv.id, presence }));
  await b.close();
}
