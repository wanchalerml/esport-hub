/**
 * เพื่อน (#esport-friends · Kelvin 1 ธ.ค. 2569) — เพิ่มเพื่อนแล้วคุยได้เลยแบบ WhatsApp
 * ช่องทาง: ค้น @username · ลิงก์เชิญเพื่อนส่วนตัว (QR = ลิงก์เดียวกัน) · คนในเซิร์ฟเวอร์เดียวกัน — ไม่ใช้เบอร์โทร/สมุดรายชื่อ
 * ความปลอดภัยผู้เยาว์ (teen-by-default): ผู้เยาว์ (< 18 / ไม่รู้วันเกิด) ไม่ปรากฏในการค้น ·
 *   คู่ที่มีผู้เยาว์ส่งคำขอได้เฉพาะผ่านลิงก์/QR ที่อีกฝ่ายแชร์เอง หรืออยู่เซิร์ฟเวอร์เดียวกัน · รอผู้ปกครองยินยอม = เพิ่มเพื่อนไม่ได้
 * กันสแปม: คำขอ 20/วัน (ทุกบัญชี · #no-24h-limit) · ถูกปฏิเสธแล้วส่งซ้ำได้หลัง 30 วัน · ตั้งได้ว่าใครส่งคำขอได้ (ทุกคน/เซิร์ฟเวอร์เดียวกัน/ไม่มีใคร)
 */
import { ageGroupOf, areFriends, assertBirthDateKnown, isActive, isBlockedBetween, requireActive, sharesServer } from "../authz";
import { notifyUsers } from "../hub";
import { randomToken } from "../auth/crypto";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { assertDailyLimit } from "../safety/limits";
import { startDm } from "./dm";
import { deliver } from "./push";
import { avatarSql } from "./avatar-url";
import { presenceOf } from "./presence";

export const DECLINE_COOLDOWN_MS = 30 * 24 * 3600_000;
export type FriendPolicy = "everyone" | "same_server" | "nobody";
const POLICIES: FriendPolicy[] = ["everyone", "same_server", "nobody"];
const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

interface Person {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}
const PERSON = `p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url`;

async function profileOf(ctx: Ctx, id: string) {
  return first<Person & { birth_date: string | null; friend_requests_from: FriendPolicy; onboarded_at: number | null }>(
    ctx.db,
    `SELECT ${PERSON}, p.birth_date, p.friend_requests_from, p.onboarded_at FROM profiles p WHERE p.id = ?`,
    id,
  );
}

const isMinor = (birth: string | null, now: number) => ageGroupOf(birth, now) !== "adult";

// ───────── ลิงก์เชิญเพื่อน / QR ─────────

export async function myFriendLink(ctx: Ctx): Promise<{ token: string; enabled: boolean }> {
  const uid = await requireActive(ctx);
  const r = await first<{ token: string; enabled: number }>(ctx.db, "SELECT token, enabled FROM friend_links WHERE user_id = ?", uid);
  if (r) return { token: r.token, enabled: r.enabled === 1 };
  const token = randomToken(16);
  await run(ctx.db, "INSERT INTO friend_links (user_id, token, enabled, created_at) VALUES (?, ?, 1, ?) ON CONFLICT (user_id) DO NOTHING", uid, token, ctx.now());
  return myFriendLink(ctx);
}

/** หมุนลิงก์ใหม่ (ลิงก์/QR เดิมใช้ไม่ได้ทันที) */
export async function rotateFriendLink(ctx: Ctx): Promise<{ token: string; enabled: boolean }> {
  const uid = await requireActive(ctx);
  await myFriendLink(ctx);
  await run(ctx.db, "UPDATE friend_links SET token = ?, enabled = 1, created_at = ? WHERE user_id = ?", randomToken(16), ctx.now(), uid);
  return myFriendLink(ctx);
}

export async function setFriendLinkEnabled(ctx: Ctx, enabled: boolean) {
  const uid = await requireActive(ctx);
  await myFriendLink(ctx);
  await run(ctx.db, "UPDATE friend_links SET enabled = ? WHERE user_id = ?", enabled ? 1 : 0, uid);
  return myFriendLink(ctx);
}

async function linkOwner(ctx: Ctx, token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const r = await first<{ user_id: string }>(ctx.db, "SELECT user_id FROM friend_links WHERE token = ? AND enabled = 1", token);
  return r?.user_id ?? null;
}

export type Relation = "self" | "friends" | "pending_out" | "pending_in" | "can_request" | "blocked" | "closed" | "login";

/** หน้าเปิดลิงก์/QR ของเพื่อน: โปรไฟล์ย่อ + สถานะ (ไม่ต้องล็อกอินก็ดูชื่อได้) */
export async function friendLinkInfo(ctx: Ctx, token: string): Promise<{ person: Person; relation: Relation; requestId: string | null } | null> {
  const owner = await linkOwner(ctx, token);
  if (!owner) return null;
  const p = await profileOf(ctx, owner);
  if (!p?.onboarded_at || !(await isActive(ctx.db, owner))) return null;
  const person = { id: p.id, username: p.username, display_name: p.display_name, avatar_url: p.avatar_url };
  if (!ctx.userId) return { person, relation: "login", requestId: null };
  const rel = await relationTo(ctx, ctx.userId, owner, p.friend_requests_from);
  return { person, ...rel };
}

async function relationTo(ctx: Ctx, me: string, other: string, policy: FriendPolicy): Promise<{ relation: Relation; requestId: string | null }> {
  if (me === other) return { relation: "self", requestId: null };
  if (await isBlockedBetween(ctx.db, me, other)) return { relation: "blocked", requestId: null };
  if (await areFriends(ctx.db, me, other)) return { relation: "friends", requestId: null };
  const out = await first<{ id: string }>(ctx.db, "SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", me, other);
  if (out) return { relation: "pending_out", requestId: out.id };
  const inn = await first<{ id: string }>(ctx.db, "SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", other, me);
  if (inn) return { relation: "pending_in", requestId: inn.id };
  return { relation: policy === "nobody" ? "closed" : "can_request", requestId: null };
}

// ───────── ค้นหา ─────────

/** ค้น @username (ขึ้นต้นด้วย) — ไม่แสดงผู้เยาว์/ไม่รู้วันเกิด, บัญชีรอยินยอม/ระงับ, คนที่บล็อกกัน, คนที่ปิดรับคำขอ · ผู้เยาว์ค้นได้เฉพาะคนในเซิร์ฟเวอร์เดียวกัน */
export async function searchPeople(ctx: Ctx, q: string): Promise<(Person & { relation: Relation })[]> {
  const uid = await requireActive(ctx);
  const term = q.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{2,24}$/.test(term)) return [];
  const me = await profileOf(ctx, uid);
  // #arena-age-jit-ก: ค้นหาคนแปลกหน้าครั้งแรก → ถามวันเกิดก่อน
  if (!me?.birth_date) await assertBirthDateKnown(ctx.db, uid);
  const viewerMinor = isMinor(me?.birth_date ?? null, ctx.now());
  const rows = await all<Person & { birth_date: string | null; friend_requests_from: FriendPolicy }>(
    ctx.db,
    `SELECT ${PERSON}, p.birth_date, p.friend_requests_from FROM profiles p
     WHERE p.username LIKE ?2 || '%' ESCAPE '\\' AND p.id <> ?1
       AND p.onboarded_at IS NOT NULL AND p.suspended_at IS NULL AND p.parental_consent <> 'required'
       AND p.friend_requests_from <> 'nobody'
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?1))
     ORDER BY length(p.username), p.username LIMIT 20`,
    uid,
    term.replace(/_/g, "\\_"),
  );
  const out: (Person & { relation: Relation })[] = [];
  for (const r of rows) {
    const same = await sharesServer(ctx.db, uid, r.id);
    if (isMinor(r.birth_date, ctx.now()) && !same) continue; // ผู้เยาว์ไม่ปรากฏในการค้น (ยกเว้นเซิร์ฟเวอร์เดียวกัน)
    if (viewerMinor && !same) continue;
    if (r.friend_requests_from === "same_server" && !same) continue;
    const { relation } = await relationTo(ctx, uid, r.id, r.friend_requests_from);
    out.push({ id: r.id, username: r.username, display_name: r.display_name, avatar_url: r.avatar_url, relation });
    if (out.length >= 10) break;
  }
  return out;
}

// ───────── คำขอเป็นเพื่อน ─────────

/**
 * ส่งคำขอ: { user_id } (จากค้นหา/โปรไฟล์/เซิร์ฟเวอร์) หรือ { token } (ลิงก์/QR ที่อีกฝ่ายแชร์)
 * อีกฝ่ายส่งคำขอมาก่อนแล้ว = รับอัตโนมัติ (เป็นเพื่อนทันที)
 */
export async function sendFriendRequest(ctx: Ctx, input: { user_id?: string; token?: string }): Promise<{ status: "pending" | "friends"; requestId?: string; threadId?: string }> {
  const uid = await requireActive(ctx); // รอผู้ปกครองยินยอม/ระงับ = เพิ่มเพื่อนไม่ได้
  let to = input.user_id ?? null;
  let viaLink = false;
  if (input.token) {
    to = await linkOwner(ctx, String(input.token));
    if (!to) throw notFound("friend_link_invalid");
    viaLink = true;
  }
  if (!to || to === uid) throw invalid("invalid_friend");
  const target = await profileOf(ctx, to);
  if (!target?.onboarded_at || !(await isActive(ctx.db, to))) throw notFound("user_not_found");
  if (await isBlockedBetween(ctx.db, uid, to)) throw forbidden("friend_not_allowed");
  if (await areFriends(ctx.db, uid, to)) return { status: "friends", threadId: await startDm(ctx, to) };
  // อีกฝ่ายขอมาแล้ว → รับเลย
  const reverse = await first<{ id: string }>(ctx.db, "SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", to, uid);
  if (reverse) return { status: "friends", threadId: await acceptFriendRequest(ctx, reverse.id) };

  const same = await sharesServer(ctx.db, uid, to);
  const me = await profileOf(ctx, uid);
  if (target.friend_requests_from === "nobody") throw forbidden("friend_requests_closed");
  if (target.friend_requests_from === "same_server" && !same && !viaLink) throw forbidden("friend_requests_closed");
  // #arena-age-jit-ก: ขอเป็นเพื่อนคนแปลกหน้า (ไม่ใช่ลิงก์/เซิร์ฟเวอร์เดียวกัน) ครั้งแรก → ถามวันเกิดก่อน
  if (!me?.birth_date && !same && !viaLink) await assertBirthDateKnown(ctx.db, uid);
  // ผู้เยาว์ (ฝั่งใดฝั่งหนึ่ง): เฉพาะลิงก์/QR ที่อีกฝ่ายแชร์เอง หรือเซิร์ฟเวอร์เดียวกัน
  if ((isMinor(target.birth_date, ctx.now()) || isMinor(me?.birth_date ?? null, ctx.now())) && !same && !viaLink) throw forbidden("friend_minor_protected");
  const declined = await first<{ decided_at: number }>(
    ctx.db,
    "SELECT decided_at FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'declined' ORDER BY decided_at DESC LIMIT 1",
    uid,
    to,
  );
  if (declined && ctx.now() - declined.decided_at < DECLINE_COOLDOWN_MS) throw new AppError("friend_recently_declined", 429);
  const pending = await first<{ id: string }>(ctx.db, "SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", uid, to);
  await assertDailyLimit(ctx, uid, "friend_requests");
  // #arena-invite-autofriend (Kelvin 8 ธ.ค. 21:23): ลิงก์/QR ที่เจ้าของแชร์เอง = เชิญแล้ว → คนกด "ตอบรับ" เป็นเพื่อนทันที + เปิดแชท
  // (ไม่ต้องส่ง/รอคำขอซ้ำ) · กันเหมือนเดิม: ตัวเอง · บล็อก · ลิงก์ถูกปิด/เปลี่ยน · ปิดรับเพื่อน (nobody) · จำกัดต่อวัน
  if (viaLink) return { status: "friends", threadId: await befriendViaLink(ctx, uid, to, pending?.id ?? null) };
  if (pending) return { status: "pending", requestId: pending.id };
  const id = uuid();
  await run(
    ctx.db,
    "INSERT INTO friend_requests (id, from_id, to_id, via, created_at) VALUES (?, ?, ?, ?, ?)",
    id,
    uid,
    to,
    viaLink ? "link" : same ? "server" : "search",
    ctx.now(),
  );
  // แจ้งเตือนคำขอเพื่อน (#esport-discordlike PR-A) — ส่งตรง ≤ 5 อุปกรณ์ · ล้มเหลวไม่กระทบคำขอ
  const sender = await first<{ display_name: string | null; username: string | null }>(ctx.db, "SELECT display_name, username FROM profiles WHERE id = ?", uid);
  await deliver(ctx.env, { users: [to], title: sender?.display_name || `@${sender?.username ?? ""}`, body: "👥 +", url: "/friends" }, 5).catch(() => 0);
  await notifyUsers(ctx.env, [to], { t: "friends" }).catch(() => 0); // หน้าเพื่อนของอีกฝ่ายอัปเดตเอง (#esport-realtime)
  return { status: "pending", requestId: id };
}

/** ตอบรับลิงก์เชิญ: บันทึกคำขอ (via link · accepted) ไว้ตรวจย้อนหลัง + เป็นเพื่อน + เปิด DM + แจ้งทั้งสองฝั่ง */
async function befriendViaLink(ctx: Ctx, uid: string, owner: string, pendingId: string | null): Promise<string> {
  const now = ctx.now();
  const [a, b] = pair(uid, owner);
  await ctx.db.batch([
    pendingId
      ? ctx.db.prepare("UPDATE friend_requests SET status = 'accepted', decided_at = ? WHERE id = ?").bind(now, pendingId)
      : ctx.db.prepare("INSERT INTO friend_requests (id, from_id, to_id, via, status, created_at, decided_at) VALUES (?, ?, ?, 'link', 'accepted', ?, ?)").bind(uuid(), uid, owner, now, now),
    ctx.db.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(a, b, now),
  ]);
  const thread = await startDm(ctx, owner);
  const me = await first<{ display_name: string | null; username: string | null }>(ctx.db, "SELECT display_name, username FROM profiles WHERE id = ?", uid);
  await deliver(ctx.env, { users: [owner], title: me?.display_name || `@${me?.username ?? ""}`, body: "👥 ✓", url: `/c/${encodeURIComponent(`dm:${thread}`)}` }, 5).catch(() => 0);
  await notifyUsers(ctx.env, [owner, uid], { t: "friends" }).catch(() => 0);
  await notifyUsers(ctx.env, [owner, uid], { t: "rooms" }).catch(() => 0);
  return thread;
}

/** รับคำขอ → เป็นเพื่อน + เปิดแชท DM ทันที (คืน thread id) */
export async function acceptFriendRequest(ctx: Ctx, requestId: string): Promise<string> {
  const uid = await requireActive(ctx);
  const r = await first<{ from_id: string; to_id: string }>(ctx.db, "SELECT from_id, to_id FROM friend_requests WHERE id = ? AND status = 'pending'", requestId);
  if (!r || r.to_id !== uid) throw notFound("request_not_found");
  if (!(await isActive(ctx.db, r.from_id)) || (await isBlockedBetween(ctx.db, uid, r.from_id))) throw forbidden("friend_not_allowed");
  const [a, b] = pair(r.from_id, r.to_id);
  await ctx.db.batch([
    ctx.db.prepare("UPDATE friend_requests SET status = 'accepted', decided_at = ? WHERE id = ?").bind(ctx.now(), requestId),
    ctx.db.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(a, b, ctx.now()),
  ]);
  const thread = await startDm(ctx, r.from_id);
  await notifyUsers(ctx.env, [r.from_id, uid], { t: "friends" }).catch(() => 0);
  await notifyUsers(ctx.env, [r.from_id, uid], { t: "rooms" }).catch(() => 0);
  return thread;
}

export async function declineFriendRequest(ctx: Ctx, requestId: string) {
  const uid = await requireActive(ctx);
  const r = await run(ctx.db, "UPDATE friend_requests SET status = 'declined', decided_at = ? WHERE id = ? AND to_id = ? AND status = 'pending'", ctx.now(), requestId, uid);
  if (!r.meta.changes) throw notFound("request_not_found");
}

export async function cancelFriendRequest(ctx: Ctx, requestId: string) {
  const uid = await requireActive(ctx);
  const r = await run(ctx.db, "UPDATE friend_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND from_id = ? AND status = 'pending'", ctx.now(), requestId, uid);
  if (!r.meta.changes) throw notFound("request_not_found");
}

export async function listFriendRequests(ctx: Ctx) {
  const uid = await requireActive(ctx);
  const q = (col: "from_id" | "to_id", other: "from_id" | "to_id") =>
    all<Person & { request_id: string; created_at: number }>(
      ctx.db,
      `SELECT r.id AS request_id, r.created_at, ${PERSON} FROM friend_requests r JOIN profiles p ON p.id = r.${other}
       WHERE r.${col} = ? AND r.status = 'pending' ORDER BY r.created_at DESC LIMIT 100`,
      uid,
    );
  return { incoming: await q("to_id", "from_id"), outgoing: await q("from_id", "to_id") };
}

export async function listFriends(ctx: Ctx): Promise<(Person & { seen_at: number | null })[]> {
  const uid = await requireActive(ctx);
  const rows = await all<Person>(
    ctx.db,
    `SELECT ${PERSON} FROM friendships f JOIN profiles p ON p.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
     WHERE (f.user_a = ?1 OR f.user_b = ?1) AND p.suspended_at IS NULL
     ORDER BY coalesce(p.display_name, p.username) LIMIT 500`,
    uid,
  );
  // #presence-status: เห็นล่าสุดของเพื่อนที่เห็นได้ (เพื่อนที่ซ่อน/ผู้เยาว์ค่าเริ่ม/ผู้ดูซ่อนเอง = null)
  const seen = await presenceOf(ctx, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, seen_at: seen.get(r.id) ?? null }));
}

/** เลิกเป็นเพื่อน (ห้อง DM เดิมยังอ่านได้ · ส่งต่อได้ตามสิทธิ์ DM เดิม เช่น เซิร์ฟเวอร์เดียวกัน) */
export async function unfriend(ctx: Ctx, otherId: string) {
  const uid = await requireActive(ctx);
  const [a, b] = pair(uid, otherId);
  await run(ctx.db, "DELETE FROM friendships WHERE user_a = ? AND user_b = ?", a, b);
  // #chat-pin: ลบเพื่อน = หมุดแชท 1:1 ระหว่างสองคนหาย (ทั้งสองฝั่ง)
  await run(
    ctx.db,
    `DELETE FROM chat_pins WHERE user_id IN (?1, ?2) AND room IN (
       SELECT 'dm:' || t.id FROM dm_threads t WHERE t.is_group = 0
         AND EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = t.id AND m.user_id = ?1)
         AND EXISTS (SELECT 1 FROM dm_members m WHERE m.thread_id = t.id AND m.user_id = ?2))`,
    uid,
    otherId,
  );
}

export async function setFriendPolicy(ctx: Ctx, policy: string) {
  const uid = await requireActive(ctx);
  if (!POLICIES.includes(policy as FriendPolicy)) throw invalid("invalid_policy");
  await run(ctx.db, "UPDATE profiles SET friend_requests_from = ?, updated_at = ? WHERE id = ?", policy, ctx.now(), uid);
}

export async function myFriendPolicy(ctx: Ctx): Promise<FriendPolicy> {
  const uid = await requireActive(ctx);
  return (await first<{ p: FriendPolicy }>(ctx.db, "SELECT friend_requests_from AS p FROM profiles WHERE id = ?", uid))?.p ?? "everyone";
}

/** สถานะความสัมพันธ์สำหรับหน้าโปรไฟล์ /u/:id */
export async function relationWith(ctx: Ctx, otherId: string) {
  const uid = await requireActive(ctx);
  const p = await profileOf(ctx, otherId);
  if (!p) throw notFound();
  return relationTo(ctx, uid, otherId, p.friend_requests_from);
}
