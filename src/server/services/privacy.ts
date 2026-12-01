/**
 * PDPA (#esport-safety ข้อ 5): ดาวน์โหลดข้อมูลของฉัน (JSON) + ลบบัญชีเอง · บันทึกคำขอใน data_requests
 * ลบบัญชี = โปรไฟล์/ข้อความ (ห้องที่เป็นสมาชิก + เซิร์ฟเวอร์ที่ถูกแบน)/รูปสำรองใน DO/เซิร์ฟเวอร์ที่เป็นเจ้าของ/ทุกแถวใน D1
 * เหลือเฉพาะข้อมูลจราจร (traffic_sessions) จนครบกำหนดตามกฎหมาย + บันทึกคำขอ (data_requests)
 */
import { requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { invalid } from "../errors";
import { deleteAccount } from "./consent";

async function roomsOf(ctx: Ctx, uid: string) {
  return (
    await all<{ room: string }>(
      ctx.db,
      `SELECT 'channel:' || c.id AS room FROM channels c JOIN members m ON m.server_id = c.server_id WHERE m.user_id = ?1
       UNION SELECT 'channel:' || c.id FROM channels c JOIN server_bans b ON b.server_id = c.server_id WHERE b.user_id = ?1
       UNION ALL SELECT 'dm:' || thread_id FROM dm_members WHERE user_id = ?1`,
      uid,
    )
  ).map((r) => r.room);
}

export async function exportMyData(ctx: Ctx) {
  const uid = requireUser(ctx);
  const reqId = uuid();
  await run(ctx.db, "INSERT INTO data_requests (id, user_id, kind, created_at) VALUES (?, ?, 'export', ?)", reqId, uid, ctx.now());
  const q = <T>(sql: string) => all<T>(ctx.db, sql, uid);
  const rooms = await roomsOf(ctx, uid);
  const messages: Record<string, unknown[]> = {};
  for (const room of rooms.slice(0, 200)) {
    try {
      const ns = ctx.env.CHAT_ROOM;
      const list = await ns.get(ns.idFromName(room)).exportAuthor(uid);
      if (list.length) messages[room] = list;
    } catch {
      // ห้องที่ไม่เคยเปิด
    }
  }
  const consent = await first<Record<string, unknown>>(
    ctx.db,
    "SELECT status, parent_email, consent_version, consent_locale, deadline_at, requested_at, granted_at, withdrawn_at FROM parental_consents WHERE user_id = ?",
    uid,
  );
  const data = {
    exported_at: new Date(ctx.now()).toISOString(),
    note: "ข้อมูลส่วนบุคคลของคุณบน AaiixZ Arena (ร่างรูปแบบ — รอทนายตรวจขอบเขต)",
    account: await first(ctx.db, "SELECT id, email, email_verified, created_at FROM users WHERE id = ?", uid),
    login_providers: await q("SELECT provider, created_at FROM auth_accounts WHERE user_id = ?"),
    profile: await first(
      ctx.db,
      "SELECT username, display_name, avatar_url, country_zone, birth_date, age_group, allow_stranger_dm, parental_consent, onboarded_at, playing_game_id, created_at FROM profiles WHERE id = ?",
      uid,
    ),
    parental_consent: consent ? { ...consent, parent_email: consent.parent_email ? "(เก็บไว้ ไม่แสดงในไฟล์นี้)" : null } : null,
    legal_acceptances: await q("SELECT doc, version, accepted_at FROM legal_acceptances WHERE user_id = ?"),
    servers: await q("SELECT s.id, s.name, m.role, m.nickname, m.joined_at FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = ?"),
    dm_threads: await q("SELECT thread_id, joined_at FROM dm_members WHERE user_id = ?"),
    messages,
    lfg_posts: await q("SELECT id, game_id, zone, rank, language, play_time, note, created_at, expires_at FROM lfg_posts WHERE author_id = ?"),
    favorite_games: await q("SELECT game_id, created_at FROM favorite_games WHERE user_id = ?"),
    blocks: await q("SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ?"),
    reports_filed: await q("SELECT target_type, reason, status, created_at FROM reports WHERE reporter_id = ?"),
    feedback: await q("SELECT kind, message, created_at FROM feedback WHERE user_id = ?"),
    traffic_sessions: await q("SELECT ip, user_agent, started_at, last_seen_at, ended_at FROM traffic_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 1000"),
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
