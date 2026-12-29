/**
 * PDPA (#esport-safety ข้อ 5): ดาวน์โหลดข้อมูลของฉัน (JSON) + ลบบัญชีเอง · บันทึกคำขอใน data_requests
 * ลบบัญชี = โปรไฟล์/ข้อความ (ทุกห้องที่เคยอยู่ ตาม room_history)/รูปสำรองใน DO/เซิร์ฟเวอร์ที่เป็นเจ้าของ/ทุกแถวใน D1
 * เหลือเฉพาะข้อมูลจราจร (traffic_sessions) จนครบกำหนดตามกฎหมาย + บันทึกคำขอ (data_requests)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { invalid } from "../errors";
import { deleteAccount } from "./consent";
import { exportStars } from "./stars";
import { roomsEverOf } from "./room-history";

/** ชื่อห้องสำหรับไฟล์ส่งออก — ไม่ใส่ชื่อ/ข้อมูลของสมาชิกคนอื่น */
async function roomLabels(ctx: Ctx, rooms: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const room of rooms) {
    const [kind, id] = room.split(":");
    if (kind === "channel") {
      const r = await first<{ s: string; c: string }>(ctx.db, "SELECT s.name AS s, c.name AS c FROM channels c JOIN servers s ON s.id = c.server_id WHERE c.id = ?", id);
      out[room] = r ? `${r.s} #${r.c}` : "(ห้องถูกลบแล้ว)";
    } else {
      const r = await first<{ is_group: number; name: string | null }>(ctx.db, "SELECT is_group, name FROM dm_threads WHERE id = ?", id);
      out[room] = r?.is_group === 1 ? `กลุ่ม DM${r.name ? `: ${r.name}` : ""}` : "DM";
    }
  }
  return out;
}

export async function exportMyData(ctx: Ctx) {
  const uid = requireUser(ctx);
  const reqId = uuid();
  await run(ctx.db, "INSERT INTO data_requests (id, user_id, kind, created_at) VALUES (?, ?, 'export', ?)", reqId, uid, ctx.now());
  const q = <T>(sql: string) => all<T>(ctx.db, sql, uid);
  const rooms = await roomsEverOf(ctx, uid);
  // ข้อความของเราเท่านั้น (ค้นตาม author ในทุกห้องที่เคยอยู่ รวมห้องที่ออก/ถูกเตะ/ถูกแบน/ออกกลุ่ม DM) + ชื่อห้อง/เวลา
  const messages: { room: string; room_name: string; items: unknown[] }[] = [];
  const found: [string, unknown[]][] = [];
  const reacted: [string, unknown[]][] = []; // #msg-react: อีโมจิที่เรากด (id ข้อความ + อีโมจิ + เวลา ไม่มีเนื้อหาของคนอื่น)
  for (const room of rooms.slice(0, 500)) {
    try {
      const ns = ctx.env.CHAT_ROOM;
      const stub = ns.get(ns.idFromName(room));
      const list = await stub.exportAuthor(uid);
      if (list.length) found.push([room, list]);
      const mine = await stub.exportReactions(uid);
      if (mine.length) reacted.push([room, mine]);
    } catch {
      // ห้องที่ไม่เคยเปิด
    }
  }
  const labels = await roomLabels(ctx, [...found, ...reacted].map(([r]) => r));
  for (const [room, items] of found) messages.push({ room, room_name: labels[room], items });
  const consent = await first<Record<string, unknown>>(
    ctx.db,
    "SELECT status, parent_email, consent_version, consent_locale, deadline_at, requested_at, granted_at, withdrawn_at FROM parental_consents WHERE user_id = ?",
    uid,
  );
  const data = {
    exported_at: new Date(ctx.now()).toISOString(),
    note: "ข้อมูลส่วนบุคคลของคุณบน AaiixZ Chat (ร่างรูปแบบ — รอทนายตรวจขอบเขต)",
    account: await first(ctx.db, "SELECT id, email, email_verified, created_at FROM users WHERE id = ?", uid),
    login_providers: await q("SELECT provider, created_at FROM auth_accounts WHERE user_id = ?"),
    profile: await first(
      ctx.db,
      "SELECT username, display_name, avatar_url, avatar_mode, bio, status_emoji, status_text, status_expires_at, banner, username_changed_at, profile_visibility, show_online, show_playing, country_zone, birth_date, age_group, allow_stranger_dm, friend_requests_from, coalesce(ui_locale, locale) AS locale, speech_lang, parental_consent, onboarded_at, playing_game_id, playing_since, created_at FROM profiles WHERE id = ?",
      uid,
    ),
    parental_consent: consent ? { ...consent, parent_email: consent.parent_email ? "(เก็บไว้ ไม่แสดงในไฟล์นี้)" : null } : null,
    legal_acceptances: await q("SELECT doc, version, accepted_at FROM legal_acceptances WHERE user_id = ?"),
    servers: await q("SELECT s.id, s.name, m.role, m.nickname, m.joined_at FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = ?"),
    dm_threads: await q("SELECT thread_id, joined_at FROM dm_members WHERE user_id = ?"),
    messages,
    // #msg-pin-star: ข้อความที่ฉันติดดาว (ห้อง + id + เวลา ไม่มีเนื้อหาของคนอื่น)
    starred_messages: await exportStars(ctx, uid),
    reactions: reacted.map(([room, items]) => ({ room, room_name: labels[room], items })),
    lfg_posts: await q("SELECT id, game_id, zone, rank, language, play_time, note, created_at, expires_at FROM lfg_posts WHERE author_id = ?"),
    // #timeline: โพสต์ของเรา + จำนวนคนที่เลือก (ไม่ใส่ชื่อ/ไอดีคนอื่น)
    timeline_posts: await q("SELECT p.id, p.body, p.audience, (SELECT count(*) FROM post_people x WHERE x.post_id = p.id) AS people_count, p.created_at, p.deleted_at, y.kind AS party_kind, y.topic AS party_topic, y.starts_at AS party_starts_at, y.slots AS party_slots, y.closed_at AS party_closed_at FROM posts p LEFT JOIN post_parties y ON y.post_id = p.id WHERE p.author_id = ? ORDER BY p.created_at"),
    favorite_games: await q("SELECT game_id, created_at FROM favorite_games WHERE user_id = ?"),
    // #esport-profile: ไอดีในเกม + รูปโปรไฟล์ที่อัปโหลด (ตัวไฟล์เป็น base64)
    game_handles: await q("SELECT game_id, handle, visibility, updated_at FROM game_handles WHERE user_id = ?"),
    avatar_upload: await avatarExport(ctx, uid),
    // #esport-discordlike PR-A: อุปกรณ์ที่รับแจ้งเตือน (ตัด endpoint ให้เหลือแค่ผู้ให้บริการ) + ค่าแจ้งเตือน + แชทที่ปิดเสียง
    push_devices: (await q("SELECT endpoint, created_at, last_ok_at FROM push_subscriptions WHERE user_id = ?")).map((r) => ({ ...(r as Record<string, unknown>), endpoint: String((r as { endpoint: string }).endpoint).replace(/^(https:\/\/[^/]+\/).*/, "$1…") })),
    push_prefs: await first(ctx.db, "SELECT hide_content, updated_at FROM push_prefs WHERE user_id = ?", uid),
    chat_mutes: await q("SELECT room, until, created_at FROM chat_mutes WHERE user_id = ?"),
    blocks: await q("SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ?"),
    reports_filed: await q("SELECT target_type, reason, status, created_at FROM reports WHERE reporter_id = ?"),
    feedback: await q("SELECT kind, message, created_at FROM feedback WHERE user_id = ?"),
    // #esport-ai-assistant: ชื่อผู้ช่วย + สวิตช์/ความยินยอมความจำ + สิ่งที่ผู้ช่วยจำ + บทสนทนากับผู้ช่วย AI (ตามระยะเก็บ)
    ai_assistant: await first(ctx.db, "SELECT name, memory_on, memory_consent_at, updated_at FROM ai_assistant_prefs WHERE user_id = ?", uid),
    ai_memory: await q("SELECT note, created_at FROM ai_memory WHERE user_id = ? ORDER BY created_at"),
    ai_assistant_chat: await q("SELECT m.role, m.content, m.attachment, m.created_at FROM support_messages m JOIN support_threads t ON t.id = m.thread_id WHERE t.user_id = ? ORDER BY m.created_at"),
    // ไฟล์ที่ส่งให้ผู้ช่วย (#esport-ai-media): รายการเท่านั้น (ชื่อ ชนิด ขนาด เวลา) · ไฟล์ลบอัตโนมัติตามระยะเก็บแชท
    ai_assistant_files: await q("SELECT id, kind, name, bytes, pages, created_at FROM ai_media WHERE user_id = ? ORDER BY created_at"),
    traffic_sessions: await q("SELECT ip, src_port, started_at, last_seen_at, ended_at FROM traffic_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 1000"),
  };
  await run(ctx.db, "UPDATE data_requests SET completed_at = ? WHERE id = ?", ctx.now(), reqId);
  return data;
}

/** ลบบัญชีเอง — ต้องพิมพ์ยืนยัน "DELETE" */
export async function deleteMyAccount(ctx: Ctx, confirm: string) {
  const uid = requireUser(ctx);
  if (confirm !== "DELETE") throw invalid("confirm_required");
  const reqId = uuid();
  await run(ctx.db, "INSERT INTO data_requests (id, user_id, kind, created_at) VALUES (?, ?, 'delete', ?)", reqId, uid, ctx.now());
  await deleteAccount(ctx, uid);
  await run(ctx.db, "UPDATE data_requests SET completed_at = ? WHERE id = ?", ctx.now(), reqId);
}

async function avatarExport(ctx: Ctx, uid: string) {
  const a = await first<{ mime: string; data: ArrayBuffer; bytes: number; updated_at: number }>(ctx.db, "SELECT mime, data, bytes, updated_at FROM avatars WHERE user_id = ?", uid);
  if (!a) return null;
  let bin = "";
  for (const b of new Uint8Array(a.data)) bin += String.fromCharCode(b);
  return { mime: a.mime, bytes: a.bytes, updated_at: a.updated_at, data_base64: btoa(bin) };
}
