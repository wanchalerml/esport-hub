/** ข้อมูลสมมติสำหรับ E2E (DB ว่างใน .e2e/) — ผู้ใช้ 3 คน + เพื่อน + DM + กลุ่ม + เซิร์ฟเวอร์ + แอดมิน + คนยังไม่ onboard */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "@playwright/test";
import { oldServer } from "./local-d1";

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
async function signup(b: Browser, who: string, name: string, birth = "1998-04-10", zone = "th") {
  const p = await login(b, who);
  // #arena-no-age-step-ก: ฟอร์มไม่มีวันเกิด/ช่องติ๊กแล้ว (บรรทัดยืนยันอายุใต้ปุ่ม)
  await p.fill("input[name=username]", who);
  const dn = p.locator("input[name=display_name]");
  if (await dn.count()) await dn.fill(name);
  await p.click("form button.btn-primary");
  await p.waitForURL("**/home");
  // บัญชีทดสอบส่วนใหญ่เป็นผู้ใหญ่ (เทสต์ DM/ค้นหา/โทร P2P) → ใส่วันเกิดผ่าน API เดิม (ตั้งได้ครั้งเดียว)
  await api(p, "/chat/api/me/onboarding", { birth_date: birth, country_zone: zone, username: who });
  return p;
}
const myId = async (p: Page): Promise<string> => (await api(p, "/chat/api/me", null, "GET")).id;
/** #photo-swipe: ส่งรูป (PNG มีป้ายตัวหนังสือ) เป็นข้อความในห้อง · คืน key ของรูป */
async function postPhoto(p: Page, room: string, label: string, color: string): Promise<string> {
  return p.evaluate(
    async ([room, label, color]) => {
      const c = document.createElement("canvas");
      c.width = 480;
      c.height = 360;
      const g = c.getContext("2d")!;
      g.fillStyle = color;
      g.fillRect(0, 0, 480, 360);
      g.fillStyle = "#fff";
      g.font = "bold 120px sans-serif";
      g.fillText(label, 120, 220);
      const blob = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/png"));
      const m = document.cookie.match(/__Host-eh_csrf=([^;]+)/);
      const h = { "x-csrf-token": m ? decodeURIComponent(m[1]) : "" };
      const up = await fetch(`/chat/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...h, "Content-Type": "image/png" }, body: blob });
      const { key } = (await up.json()) as { key: string };
      await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, {
        method: "POST",
        headers: { ...h, "Content-Type": "application/json" },
        body: JSON.stringify({ attachments: [key], nonce: crypto.randomUUID() }),
      });
      return key;
    },
    [room, label, color] as const,
  );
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
  // คู่แยกสำหรับภาพหน้าจอในสาย (#android-share-fallback) — โทรพร้อมกับ call-speaker ได้ ไม่ชนสาย sa↔sb
  const ha = await signup(b, "e2e_ha", "HA");
  const hb = await signup(b, "e2e_hb", "HB");
  await api(hb, "/chat/api/friends/requests", { token: (await api(ha, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(ha, "/chat/api/friends", null, "GET")).requests.incoming) await api(ha, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const shotDm = `dm:${(await api(ha, "/chat/api/dms", { user_id: (await api(hb, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[ha, "ha"], [hb, "hb"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #chat-buttons-not-clipped: คู่แยก (สายจำลองระหว่างบัญชีทดสอบ) ไม่ชนสาย ton↔mint / ha↔hb ที่รันพร้อมกัน
  const ka = await signup(b, "e2e_ka", "KA");
  const kb = await signup(b, "e2e_kb", "KB");
  await api(kb, "/chat/api/friends/requests", { token: (await api(ka, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(ka, "/chat/api/friends", null, "GET")).requests.incoming) await api(ka, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const btnDm = `dm:${(await api(ka, "/chat/api/dms", { user_id: (await api(kb, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[ka, "ka"], [kb, "kb"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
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
  // #no-24h-limit: คู่บัญชีที่เพิ่งสมัคร (ไม่ย้อนอายุ) — ส่งรูป/ไฟล์/เสียงได้ทันที
  const n1 = await signup(b, "e2e_n1", "N1");
  const n2 = await signup(b, "e2e_n2", "N2");
  await api(n2, "/chat/api/friends/requests", { token: (await api(n1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(n1, "/chat/api/friends", null, "GET")).requests.incoming) await api(n1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const freshDm = `dm:${(await api(n1, "/chat/api/dms", { user_id: (await api(n2, "/chat/api/me", null, "GET")).id })).id}`;
  await n1.context().storageState({ path: `${STATE}/n1.json` });
  // #timeline: คู่เพื่อนต่อเบราว์เซอร์ (โพสต์/ลบ/เลิกเป็นเพื่อน ไม่ชนกันและไม่ชนไฟล์อื่น)
  for (const br of ["chromium", "webkit", "firefox"]) {
    const s2 = br.slice(0, 2);
    const x = await signup(b, `e2e_tl_${s2}`, `Mali ${s2}`);
    const y = await signup(b, `e2e_tm_${s2}`, `Bank ${s2}`);
    await api(y, "/chat/api/friends/requests", { token: (await api(x, "/chat/api/friends", null, "GET")).link.token });
    for (const r of (await api(x, "/chat/api/friends", null, "GET")).requests.incoming) await api(x, `/chat/api/friends/requests/${r.request_id}/accept`, {});
    await x.context().storageState({ path: `${STATE}/tl-${br}.json` });
    await y.context().storageState({ path: `${STATE}/tm-${br}.json` });
  }
  // #links-tap-outside: คู่เพื่อน + ห้องต่อเบราว์เซอร์ (เทสต์เลิกเป็นเพื่อนกลางทาง = ลิงก์ต้องถามก่อน)
  const linkDm: Record<string, { room: string; peer: string }> = {};
  for (const br of ["chromium", "webkit", "firefox"]) {
    const s2 = br.slice(0, 2);
    const x = await signup(b, `e2e_lk_${s2}`, `Link ${s2}`);
    const y = await signup(b, `e2e_lm_${s2}`, `Peer ${s2}`);
    await api(y, "/chat/api/friends/requests", { token: (await api(x, "/chat/api/friends", null, "GET")).link.token });
    for (const r of (await api(x, "/chat/api/friends", null, "GET")).requests.incoming) await api(x, `/chat/api/friends/requests/${r.request_id}/accept`, {});
    const peer = await myId(y);
    linkDm[br] = { room: `dm:${(await api(x, "/chat/api/dms", { user_id: peer })).id}`, peer };
    await x.context().storageState({ path: `${STATE}/lk-${br}.json` });
    await y.context().storageState({ path: `${STATE}/lm-${br}.json` });
  }
  // #chat-composer-plus: บัญชีแยกต่อเบราว์เซอร์ (นับปุ่มใช้บ่อยต่อบัญชี) + เซิร์ฟเวอร์ของตัวเอง (ห้องให้ส่งตำแหน่ง)
  const composer: Record<string, string> = {};
  for (const br of ["chromium", "webkit", "firefox"]) {
    const x = await signup(b, `e2e_cp_${br.slice(0, 2)}`, `CP ${br}`);
    composer[br] = oldServer(`CP ${br}`, "la", await myId(x)).channel;
    await x.context().storageState({ path: `${STATE}/cp-${br}.json` });
  }
  // #ai-composer-same: บัญชีแยก (ห้องผู้ช่วย + ห้องของตัวเองไว้เทียบช่องพิมพ์) — ไม่ชนเพดานเสียง/ไฟล์รายวันกับ ai-voice/ai-media
  const ac = await signup(b, "e2e_ac", "AC");
  const aiComposerRoom = oldServer("AC", "la", await myId(ac)).channel;
  await ac.context().storageState({ path: `${STATE}/ac.json` });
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
    oldServer(`Pin server ${br}`, "th", pinIds[i]);
    await pins[i].context().storageState({ path: `${STATE}/pin-${br}.json` });
  }
  // #photo-viewer: บัญชีแยกต่อเบราว์เซอร์ + ห้องของตัวเอง (ส่งรูปแล้วนับข้อความ ไม่ชนเทสต์อื่น)
  const photoRooms: Record<string, string> = {};
  for (const br of ["chromium", "webkit", "firefox"]) {
    const x = await signup(b, `e2e_pv_${br.slice(0, 2)}`, `PV ${br}`);
    photoRooms[br] = oldServer(`PV ${br}`, "la", await myId(x)).channel;
    await x.context().storageState({ path: `${STATE}/pv-${br}.json` });
  }
  // #photo-viewer-fix1: สายเข้าตอนเปิดรูปอยู่ — คู่โทรแยก (pc1 โทร → pc2 ดูรูป) ไม่ชนคู่โทรอื่น · pc2 มีห้องของตัวเองไว้ส่งรูป
  const pc1 = await signup(b, "e2e_pc1", "Caller PC");
  const pc2 = await signup(b, "e2e_pc2", "Viewer PC");
  await api(pc1, "/chat/api/friends/requests", { token: (await api(pc2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(pc2, "/chat/api/friends", null, "GET")).requests.incoming) await api(pc2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const pcDm = `dm:${(await api(pc1, "/chat/api/dms", { user_id: (await api(pc2, "/chat/api/me", null, "GET")).id })).id}`;
  const pcChannel = oldServer("PC photos", "la", await myId(pc2)).channel;
  for (const [x, n] of [[pc1, "pc1"], [pc2, "pc2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #photo-swipe: ห้องที่มีรูปจากหลายคน — ผู้ดู (sv) บล็อก sb · วัยรุ่น (st) ไม่มีเพื่อน = รูปคนอื่นเบลอ
  // ลำดับรูป: p1 so · p2 so · p3 sb (บล็อก) · p4 so · p5 sv · p6 so → sv ปัดได้ p1 p2 p4 p5 p6
  const wso = await signup(b, "e2e_pso", "Swipe Owner");
  const wsb = await signup(b, "e2e_psb", "Swipe Blocked");
  const wsv = await signup(b, "e2e_psv", "Swipe Viewer");
  const wst = await signup(b, "e2e_pst", "Swipe Teen", new Date(Date.now() - 15.5 * 365.25 * 864e5).toISOString().slice(0, 10), "la");
  const swipeRoom = oldServer("Swipe photos", "la", await myId(wso), [await myId(wsb), await myId(wsv), await myId(wst)]).channel;
  await api(wsv, `/chat/api/blocks/${(await api(wsb, "/chat/api/me", null, "GET")).id}`, undefined, "PUT");
  const swipeKeys: Record<string, string> = {};
  for (const [x, label, color] of [[wso, "p1", "#c33"], [wso, "p2", "#3a3"], [wsb, "p3", "#333"], [wso, "p4", "#33c"], [wsv, "p5", "#c80"], [wso, "p6", "#808"]] as const) {
    swipeKeys[label] = await postPhoto(x, swipeRoom, label, color);
  }
  // ผู้เยาว์เห็นรูปเบลอเฉพาะจากคนที่ไม่อยู่เซิร์ฟเวอร์เดียวกัน (ห้องในเซิร์ฟเวอร์ = ทุกคน trusted) → DM กับเพื่อนผู้ใหญ่ที่ไม่อยู่เซิร์ฟเวอร์เดียวกัน
  const wsf = await signup(b, "e2e_psf", "Swipe Friend");
  await api(wst, "/chat/api/friends/requests", { token: (await api(wsf, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(wsf, "/chat/api/friends", null, "GET")).requests.incoming) await api(wsf, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const swipeTeenDm = `dm:${(await api(wsf, "/chat/api/dms", { user_id: (await api(wst, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [label, color] of [["f1", "#a52"], ["f2", "#259"]] as const) swipeKeys[label] = await postPhoto(wsf, swipeTeenDm, label, color);
  for (const [x, n] of [[wso, "pso"], [wsv, "psv"], [wst, "pst"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #stt-correct: บัญชีแยก (ห้องของตัวเอง) — แก้คำถอดเสียง/ยินยอมเก็บคู่ ไม่ชนห้องเสียงของ nok/ton
  const stc = await signup(b, "e2e_stc", "STC");
  const sttRoom = oldServer("STC", "la", await myId(stc)).channel;
  await stc.context().storageState({ path: `${STATE}/stc.json` });
  // #lao-record-verify: ผู้อ่านสคริปต์ลาว (ผู้ใหญ่) แยกบัญชี ไม่ชนการยินยอม/ถอนของ stc
  const lab = await signup(b, "e2e_lab", "LAB");
  await lab.context().storageState({ path: `${STATE}/lab.json` });
  const qc = await signup(b, "e2e_qc", "QC");
  await qc.context().storageState({ path: `${STATE}/qc.json` });
  const group = `dm:${(await api(nok, "/chat/api/dms/group", { user_ids: [tonId, mintId], name: "Squad" })).id}`;
  const srv = oldServer("AaiixZ Fans", "th", nokId);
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
  // #name-tap-dm: ต่อเบราว์เซอร์ (ห้อง DM ที่สร้างตอนส่งข้อความแรกไม่ชนกัน) — เจ้าของเซิร์ฟเวอร์ (ta) + ผู้ใหญ่เปิดรับ DM (tb) + กลุ่ม DM
  // + บัญชีร่วม: ผู้ใหญ่ปิดรับ DM (tc) · วัยรุ่น 15 ปี โซนลาว (tt) — เทสเปิดโปรไฟล์แทน (อ่านอย่างเดียว ไม่สร้างห้อง)
  const tc = await signup(b, "e2e_tc", "Closed DM");
  const teenBirth = new Date(Date.now() - 15.5 * 365.25 * 864e5).toISOString().slice(0, 10);
  const tt = await signup(b, "e2e_tt", "Teen", teenBirth, "la");
  const tcId = (await api(tc, "/chat/api/me", null, "GET")).id;
  const ttId = (await api(tt, "/chat/api/me", null, "GET")).id;
  const nameTap: Record<string, { channel: string; group: string; ta: string; tb: string; tc: string; tt: string }> = {};
  const openDmIds: string[] = [];
  for (const br of ["chromium", "webkit", "firefox"]) {
    const ta = await signup(b, `e2e_ta_${br.slice(0, 2)}`, `Tap A ${br}`);
    const tb = await signup(b, `e2e_tb_${br.slice(0, 2)}`, `Tap B ${br}`);
    const taId = (await api(ta, "/chat/api/me", null, "GET")).id;
    const tbId = (await api(tb, "/chat/api/me", null, "GET")).id;
    openDmIds.push(tbId);
    const { channel } = oldServer(`Tap ${br}`, "la", taId, [tbId, tcId, ttId]);
    const group = `dm:${(await api(ta, "/chat/api/dms/group", { user_ids: [tbId, tcId], name: `Tap group ${br}` })).id}`;
    // ข้อความจากแต่ละคน (ชื่อผู้ส่งให้แตะ) — หลายข้อความไว้ทดสอบกลับตำแหน่งเดิม
    for (const [x, who] of [[tb, "B"], [tc, "C"], [tt, "T"]] as const) {
      for (let i = 0; i < 6; i++) await api(x, `/chat/api/rooms/${encodeURIComponent(channel)}/messages`, { content: `${who} msg ${i} ` + "ข้อความ ".repeat(8), nonce: crypto.randomUUID() });
    }
    for (const [x, who] of [[tb, "B"], [tc, "C"]] as const) await api(x, `/chat/api/rooms/${encodeURIComponent(group)}/messages`, { content: `${who} in group`, nonce: crypto.randomUUID() });
    await ta.context().storageState({ path: `${STATE}/ta-${br}.json` });
    nameTap[br] = { channel, group, ta: taId, tb: tbId, tc: tcId, tt: ttId };
  }
  execFileSync("npx", ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--command", `UPDATE profiles SET allow_stranger_dm = 1 WHERE id IN (${openDmIds.map((x) => `'${x}'`).join(",")})`], { stdio: "ignore" });
  // ยังไม่ onboard
  const fresh = await login(b, "e2e_new");
  await fresh.waitForURL("**/onboarding**");
  await fresh.context().storageState({ path: `${STATE}/new.json` });
  // #sw-expired-wipe: บัญชีแยก 3 บัญชี (ทำ session หมด/ส่งข้อความทดสอบ) — ใช้ session จากตอนสมัคร ไม่ล็อกอินอีเมลซ้ำ (เพดาน 5 ครั้ง/ชม.) · ไม่ชนเทสอื่น
  const sw1 = await signup(b, "e2e_sw1", "SW1");
  const sw2 = await signup(b, "e2e_sw2", "SW2");
  const sw3 = await signup(b, "e2e_sw3", "SW3");
  await api(sw3, "/chat/api/friends/requests", { token: (await api(sw2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(sw2, "/chat/api/friends", null, "GET")).requests.incoming) await api(sw2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const swDm = `dm:${(await api(sw2, "/chat/api/dms", { user_id: (await api(sw3, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[sw1, "sw1"], [sw2, "sw2"], [sw3, "sw3"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #chat-text-size: บัญชีแยก 2 บัญชี (ชื่อไทยมีสระบน/ล่าง + ข้อความไทย/ลาว) — ภาพรายการแชท/ในห้อง/สายเข้า 360px · ไม่ชนเทสอื่น
  const tz1 = await signup(b, "e2e_tz1", "น้ำผึ้ง ฟ้าใส");
  const tz2 = await signup(b, "e2e_tz2", "ญาญ่า ปู่ทึ่ง");
  await api(tz2, "/chat/api/friends/requests", { token: (await api(tz1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(tz1, "/chat/api/friends", null, "GET")).requests.incoming) await api(tz1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const tzDm = `dm:${(await api(tz1, "/chat/api/dms", { user_id: (await api(tz2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, t] of [[tz2, "สวัสดีครับ คืนนี้ตี้กันไหม ฟ้าผ่าก็ไม่หยุด 🎮"], [tz1, "ได้เลย ปู่ทึ่งญาญ่า เดี๋ยวเปิดห้องให้ ร่วมด้วยช่วยกัน"], [tz2, "ສະບາຍດີ ມື້ນີ້ຫຼິ້ນເກມບໍ່"], [tz1, "ข้อความยาวเพื่อดูการตัดบรรทัดของสระบนล่าง ฎีกา ฏิมา ปฏิทิน ฤๅษี ผู้ใหญ่ ที่นี่ ".repeat(2)]] as const)
    await api(x, `/chat/api/rooms/${encodeURIComponent(tzDm)}/messages`, { content: t, nonce: crypto.randomUUID() });
  for (const [x, n] of [[tz1, "tz1"], [tz2, "tz2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #call-ui: คู่โทรแยก (cu1 → cu2) — ภาพ/ขนาดตัวหนังสือ/แผ่นเพิ่มเติม · ชื่อไทยมีสระบน/ล่าง
  const cu1 = await signup(b, "e2e_cu1", "น้ำผึ้ง ฟ้าใส");
  const cu2 = await signup(b, "e2e_cu2", "ปู่ทึ่ง ใจดี");
  await api(cu2, "/chat/api/friends/requests", { token: (await api(cu1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(cu1, "/chat/api/friends", null, "GET")).requests.incoming) await api(cu1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const cuDm = `dm:${(await api(cu1, "/chat/api/dms", { user_id: (await api(cu2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[cu1, "cu1"], [cu2, "cu2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #call-bg-keep: คู่โทรแยก (bg1 → bg2) — จอดับ/สลับแอประหว่างสาย ไม่ชนคู่ ton↔mint
  const bg1 = await signup(b, "e2e_bg1", "BG Caller");
  const bg2 = await signup(b, "e2e_bg2", "BG Callee");
  await api(bg1, "/chat/api/friends/requests", { token: (await api(bg2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(bg2, "/chat/api/friends", null, "GET")).requests.incoming) await api(bg2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const bgDm = `dm:${(await api(bg1, "/chat/api/dms", { user_id: (await api(bg2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[bg1, "bg1"], [bg2, "bg2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #call-record: คู่โทรแยกของบันทึกเสียงสาย
  const rec1 = await signup(b, "e2e_rec1", "Rec One");
  const rec2 = await signup(b, "e2e_rec2", "Rec Two");
  await api(rec1, "/chat/api/friends/requests", { token: (await api(rec2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(rec2, "/chat/api/friends", null, "GET")).requests.incoming) await api(rec2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const recDm = `dm:${(await api(rec1, "/chat/api/dms", { user_id: (await api(rec2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[rec1, "rec1"], [rec2, "rec2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #live-location: คู่เพื่อนผู้ใหญ่สำหรับแชร์ตำแหน่งสด (1 คนแชร์ได้ทีละชุด → บัญชีแยก)
  const live1 = await signup(b, "e2e_live1", "Mali");
  const live2 = await signup(b, "e2e_live2", "Nok");
  await api(live1, "/chat/api/friends/requests", { token: (await api(live2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(live2, "/chat/api/friends", null, "GET")).requests.incoming) await api(live2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const liveDm = `dm:${(await api(live1, "/chat/api/dms", { user_id: (await api(live2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[live1, "live1"], [live2, "live2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #chat-video-p2p: คู่ส่งวิดีโอจากเครื่องถึงเครื่อง
  const vid1 = await signup(b, "e2e_vid1", "Mali");
  const vid2 = await signup(b, "e2e_vid2", "Nok");
  await api(vid1, "/chat/api/friends/requests", { token: (await api(vid2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(vid2, "/chat/api/friends", null, "GET")).requests.incoming) await api(vid2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const vidDm = `dm:${(await api(vid1, "/chat/api/dms", { user_id: (await api(vid2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[vid1, "vid1"], [vid2, "vid2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #call-history: คู่ของตัวเอง (ch1 → ch2) — การ์ดสายที่คุยจบ ไม่ชนคู่อื่นที่โทรพร้อมกันคนละ worker
  const ch1 = await signup(b, "e2e_ch1", "CH Caller");
  const ch2 = await signup(b, "e2e_ch2", "CH Callee");
  await api(ch1, "/chat/api/friends/requests", { token: (await api(ch2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(ch2, "/chat/api/friends", null, "GET")).requests.incoming) await api(ch2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const chDm = `dm:${(await api(ch1, "/chat/api/dms", { user_id: (await api(ch2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[ch1, "ch1"], [ch2, "ch2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #msg-forward: fw1 ส่งต่อจากห้องกับ fw2 (ต้นทาง) ไปห้องกับ fw3 (ปลายทาง) · ไม่ชนคู่อื่น
  const fw1 = await signup(b, "e2e_fw1", "FW Forwarder");
  const fw2 = await signup(b, "e2e_fw2", "FW Source");
  const fw3 = await signup(b, "e2e_fw3", "FW Dest");
  const fwMe = (await api(fw1, "/chat/api/me", null, "GET")).id;
  for (const x of [fw2, fw3]) {
    await api(x, "/chat/api/friends/requests", { token: (await api(fw1, "/chat/api/friends", null, "GET")).link.token });
  }
  for (const r of (await api(fw1, "/chat/api/friends", null, "GET")).requests.incoming) await api(fw1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const fwSrc = `dm:${(await api(fw2, "/chat/api/dms", { user_id: fwMe })).id}`;
  const fwDst = `dm:${(await api(fw3, "/chat/api/dms", { user_id: fwMe })).id}`;
  for (const [x, n] of [[fw1, "fw1"], [fw2, "fw2"], [fw3, "fw3"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #msg-reply (rr) · #chat-search (cs) · #photo-multi (pm): คู่ของตัวเองต่อไฟล์เทสต์ (รันขนานกันใน CI ไม่ชนกัน)
  const pair = async (n: string, first: string, second: string) => {
    const x = await signup(b, `e2e_${n}1`, first);
    const y = await signup(b, `e2e_${n}2`, second);
    await api(x, "/chat/api/friends/requests", { token: (await api(y, "/chat/api/friends", null, "GET")).link.token });
    for (const r of (await api(y, "/chat/api/friends", null, "GET")).requests.incoming) await api(y, `/chat/api/friends/requests/${r.request_id}/accept`, {});
    const id = `dm:${(await api(x, "/chat/api/dms", { user_id: (await api(y, "/chat/api/me", null, "GET")).id })).id}`;
    await x.context().storageState({ path: `${STATE}/${n}1.json` });
    await y.context().storageState({ path: `${STATE}/${n}2.json` });
    return id;
  };
  const slDm = { chromium: await pair("slc", "Voice Nok", "Voice Ton"), webkit: await pair("slw", "Voice Nok", "Voice Ton") }; // #stt-spoken-lang (คู่ละเบราว์เซอร์: ภาษาพูดเก็บที่บัญชี)
  const rrDm = await pair("rr", "Reply Nok", "Maximiliano Fernández");
  const csDm = await pair("cs", "Search Nok", "Maximiliano Fernández");
  const rcDm = await pair("rc", "Ring Nok", "Maximiliano Fernández"); // จอโทรใน responsive-chat (แยกจาก call-speaker ที่โทรพร้อมกัน)
  const pmDm = await pair("pm", "Photo Nok", "Maximiliano Fernández");
  const psDm = await pair("ps", "Pin Nok", "Maximiliano Fernández"); // #msg-pin-star
  writeFileSync(`${STATE}/is-room.json`, JSON.stringify(await pair("is", "iPhone Nok", "iPhone Ton"))); // #ios-call-sound
  const rmDm = await pair("rm", "Media Nok", "Maximiliano Fernández"); // #room-media
  // #call-stay: ชุดละเบราว์เซอร์ (โทรพร้อมกันได้) — 1 โทรหา 2 · 3 = เพื่อนที่โทรซ้อนเข้ามา + ห้องอื่นให้เดินไป 3 ห้อง
  const stay: Record<string, { call: string; rooms: string[] }> = {};
  for (const br of ["chromium", "webkit"]) {
    const n = `sy${br[0]}`;
    const [a, c, d] = [await signup(b, `e2e_${n}1`, "Stay Nok"), await signup(b, `e2e_${n}2`, "น้ำผึ้ง ฟ้าใส"), await signup(b, `e2e_${n}3`, "Stay Mint")];
    const ids: string[] = [];
    for (const x of [c, d]) {
      await api(x, "/chat/api/friends/requests", { token: (await api(a, "/chat/api/friends", null, "GET")).link.token });
      for (const r of (await api(a, "/chat/api/friends", null, "GET")).requests.incoming) await api(a, `/chat/api/friends/requests/${r.request_id}/accept`, {});
      ids.push((await api(x, "/chat/api/me", null, "GET")).id);
    }
    const dm = async (id: string) => `dm:${(await api(a, "/chat/api/dms", { user_id: id })).id}`;
    const group = async (name: string) => `dm:${(await api(a, "/chat/api/dms/group", { user_ids: ids, name })).id}`;
    stay[br] = { call: await dm(ids[0]), rooms: [await dm(ids[1]), await group("Stay group A"), await group("Stay group B")] };
    for (const [x, k] of [[a, 1], [c, 2], [d, 3]] as const) await x.context().storageState({ path: `${STATE}/${n}${k}.json` });
  }
  writeFileSync(`${STATE}/call-stay.json`, JSON.stringify(stay));
  // #contact-card: cc1 เป็นเพื่อนกับ cc2 และ cc3 (cc2 กับ cc3 ไม่รู้จักกัน) · ห้อง cc1–cc3 (ส่งการ์ด) และ cc1–cc2 (ส่งต่อการ์ด)
  const cc1 = await signup(b, "e2e_cc1", "CC Sharer");
  const cc2 = await signup(b, "e2e_cc2", "CC Friend");
  const cc3 = await signup(b, "e2e_cc3", "CC Viewer");
  const ccMe = (await api(cc1, "/chat/api/me", null, "GET")).id;
  for (const x of [cc2, cc3]) await api(x, "/chat/api/friends/requests", { token: (await api(cc1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(cc1, "/chat/api/friends", null, "GET")).requests.incoming) await api(cc1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const ccView = `dm:${(await api(cc3, "/chat/api/dms", { user_id: ccMe })).id}`;
  const ccFriend = `dm:${(await api(cc2, "/chat/api/dms", { user_id: ccMe })).id}`;
  const ccFriendId = (await api(cc2, "/chat/api/me", null, "GET")).id;
  for (const [x, n] of [[cc1, "cc1"], [cc2, "cc2"], [cc3, "cc3"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #call-native-state: คู่ของตัวเอง (ns1 → ns2) — ไม่ชนคู่ bg ที่ call-bg-keep ใช้พร้อมกันคนละ worker
  const ns1 = await signup(b, "e2e_ns1", "NS Caller");
  const ns2 = await signup(b, "e2e_ns2", "NS Callee");
  await api(ns1, "/chat/api/friends/requests", { token: (await api(ns2, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(ns2, "/chat/api/friends", null, "GET")).requests.incoming) await api(ns2, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const nsDm = `dm:${(await api(ns1, "/chat/api/dms", { user_id: (await api(ns2, "/chat/api/me", null, "GET")).id })).id}`;
  for (const [x, n] of [[ns1, "ns1"], [ns2, "ns2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  // #chat-room-fit: คู่ชื่อยาว + DM (มีการ์ดสาย) + ห้องเซิร์ฟเวอร์ชื่อยาว — ไม่ชนเทสอื่น
  const fit1 = await signup(b, "e2e_fit1", "Maximiliano Fernández");
  const fit2 = await signup(b, "e2e_fit2", "Bartholomew Nakamura-Lee");
  await api(fit2, "/chat/api/friends/requests", { token: (await api(fit1, "/chat/api/friends", null, "GET")).link.token });
  for (const r of (await api(fit1, "/chat/api/friends", null, "GET")).requests.incoming) await api(fit1, `/chat/api/friends/requests/${r.request_id}/accept`, {});
  const fitDm = `dm:${(await api(fit1, "/chat/api/dms", { user_id: (await api(fit2, "/chat/api/me", null, "GET")).id })).id}`;
  await api(fit2, `/chat/api/rooms/${encodeURIComponent(fitDm)}/messages`, { content: "gg 🎮", nonce: crypto.randomUUID() });
  const fitChannel = oldServer("Weekend Tournament Squad", "th", await myId(fit1)).channel;
  for (const [x, n] of [[fit1, "fit1"], [fit2, "fit2"]] as const) await x.context().storageState({ path: `${STATE}/${n}.json` });
  writeFileSync(`${STATE}/data.json`, JSON.stringify({ linkDm, cuDm, bgDm, recDm, vidDm, liveDm, nsDm, chDm, fwSrc, fwDst, rrDm, csDm, rcDm, pmDm, psDm, rmDm, ccView, ccFriend, ccFriendId, swDm, dm, pushDm, callDm, qualityDm, speakerDm, shotDm, btnDm, speakerGroup, avatarDm, avatarGroup, freshDm, composer, photoRooms, pcDm, pcChannel, swipeRoom, swipeTeenDm, swipeKeys, aiComposerRoom, sttRoom, slDm, tzDm, fitDm, fitChannel, group, channel: srv.channel, server: srv.id, nameTap }));
  await b.close();
}
