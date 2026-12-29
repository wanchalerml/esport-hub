/**
 * ชั้นตรวจสิทธิ์ (แทน RLS ของ Postgres)
 * ทุก service / Durable Object ต้องเรียกฟังก์ชันในไฟล์นี้ก่อนอ่าน/เขียนข้อมูลของผู้อื่น
 * route ใน src/app/** ห้าม query D1 ตรง (ESLint no-restricted-imports)
 */
import type { Ctx } from "./ctx";
import { all, first } from "./db";
import { forbidden, invalid, unauthenticated } from "./errors";

export type ServerRole = "owner" | "admin" | "member";
export type AgeGroup = "unknown" | "teen" | "adult";

export function requireUser(ctx: Ctx): string {
  if (!ctx.userId) throw unauthenticated();
  return ctx.userId;
}

export async function isAppAdmin(db: D1Database, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  return !!(await first(db, "SELECT 1 AS x FROM app_admins WHERE user_id = ?", userId));
}

export async function requireAppAdmin(ctx: Ctx): Promise<string> {
  const uid = requireUser(ctx);
  if (!(await isAppAdmin(ctx.db, uid))) throw forbidden();
  return uid;
}

// ───────── อายุ / ความปลอดภัย ─────────

export function minAge(ctx: Pick<Ctx, "env">): number {
  const n = Number(ctx.env.MIN_AGE ?? "13");
  return Number.isFinite(n) && n > 0 ? n : 13;
}

/** อายุเต็มปี ณ วันนี้ (เวลา UTC) จาก 'YYYY-MM-DD' */
export function ageOn(birthDate: string, now: number): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  const t = new Date(now);
  let age = t.getUTCFullYear() - y;
  if (t.getUTCMonth() + 1 < m || (t.getUTCMonth() + 1 === m && t.getUTCDate() < d)) age--;
  return age;
}

export const ADULT_AGE = 18;
/** เกิดไม่เกินวันนี้ (YYYY-MM-DD) = อายุครบ years แล้ว — ใช้เทียบ birth_date ใน SQL ให้ตรงกับ ageOn() */
export function ageCutoff(years: number, now: number): string {
  const t = new Date(now);
  return `${t.getUTCFullYear() - years}${t.toISOString().slice(4, 10)}`;
}

/**
 * #arena-age-jit-ก (Kelvin 8 ธ.ค. 22:4x): ไม่ถามอายุตอนสมัคร — ถามวันเกิดครั้งแรกที่คนที่ยังไม่มีวันเกิดจะใช้
 * ค้นหา/ขอเป็นเพื่อนคนแปลกหน้า · เปิด/รับ DM คนแปลกหน้า · ห้อง 18+ → client เปิดแผ่นกรอกวันเกิดเมื่อเจอ code นี้
 */
export const AGE_REQUIRED = "age_required";
export async function assertBirthDateKnown(db: D1Database, userId: string): Promise<void> {
  const p = await first<{ birth_date: string | null }>(db, "SELECT birth_date FROM profiles WHERE id = ?", userId);
  if (!p?.birth_date) throw forbidden(AGE_REQUIRED);
}

export function ageGroupOf(birthDate: string | null, now: number): AgeGroup {
  if (!birthDate) return "unknown";
  return ageOn(birthDate, now) < ADULT_AGE ? "teen" : "adult";
}

interface SafetyRow {
  birth_date: string | null;
  allow_stranger_dm: number;
  parental_consent: string;
  onboarded_at: number | null;
  suspended_at: number | null;
}

export type AccountStatus = "onboarding" | "pending_consent" | "suspended" | "active";

async function safetyOf(db: D1Database, userId: string) {
  return first<SafetyRow>(
    db,
    "SELECT birth_date, allow_stranger_dm, parental_consent, onboarded_at, suspended_at FROM profiles WHERE id = ?",
    userId,
  );
}

function statusOf(s: SafetyRow | null): AccountStatus {
  if (!s?.onboarded_at) return "onboarding";
  if (s.suspended_at) return "suspended";
  if (s.parental_consent === "required") return "pending_consent";
  return "active";
}

export async function accountStatus(db: D1Database, userId: string): Promise<AccountStatus> {
  return statusOf(await safetyOf(db, userId));
}

/** ใช้งานได้เต็ม: onboard แล้ว · ไม่รอผู้ปกครองยินยอม · ไม่ถูกระงับ */
export async function isActive(db: D1Database, userId: string): Promise<boolean> {
  return (await accountStatus(db, userId)) === "active";
}

/** ใช้ฟีเจอร์สังคม (เซิร์ฟเวอร์/DM/ส่งข้อความ) ได้เมื่อ onboard แล้ว และไม่ติดรอผู้ปกครองยืนยัน */
export async function requireActive(ctx: Ctx): Promise<string> {
  const uid = requireUser(ctx);
  const st = statusOf(await safetyOf(ctx.db, uid));
  if (st === "onboarding") throw forbidden("onboarding_required");
  if (st === "pending_consent") throw forbidden("parental_consent_required");
  if (st === "suspended") throw forbidden("account_suspended");
  return uid;
}

// ───────── เซิร์ฟเวอร์ ─────────

export async function serverRole(db: D1Database, serverId: string, userId: string | null): Promise<ServerRole | null> {
  if (!userId) return null;
  const r = await first<{ role: ServerRole }>(
    db,
    "SELECT role FROM members WHERE server_id = ? AND user_id = ?",
    serverId,
    userId,
  );
  return r?.role ?? null;
}

export async function requireServerMember(ctx: Ctx, serverId: string): Promise<ServerRole> {
  const role = await serverRole(ctx.db, serverId, requireUser(ctx));
  if (!role) throw forbidden("not_a_member");
  return role;
}

export async function requireServerAdmin(ctx: Ctx, serverId: string): Promise<ServerRole> {
  const role = await requireServerMember(ctx, serverId);
  if (role !== "owner" && role !== "admin") throw forbidden();
  return role;
}

export async function requireServerOwner(ctx: Ctx, serverId: string): Promise<void> {
  if ((await requireServerMember(ctx, serverId)) !== "owner") throw forbidden();
}

export async function sharesServer(db: D1Database, a: string, b: string): Promise<boolean> {
  return !!(await first(
    db,
    `SELECT 1 AS x FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id
     WHERE m1.user_id = ? AND m2.user_id = ? LIMIT 1`,
    a,
    b,
  ));
}

// ───────── บล็อก / DM ─────────

export async function isBlockedBetween(db: D1Database, a: string, b: string): Promise<boolean> {
  return !!(await first(
    db,
    `SELECT 1 AS x FROM blocks
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`,
    a,
    b,
    b,
    a,
  ));
}

/** คู่ที่บล็อกกัน (ฝั่งใดก็ได้) ที่มีคนใดคนหนึ่งใน ids → id → คนที่ต้องไม่เห็นกัน (#msg-react) */
export async function blockedMap(db: D1Database, ids: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!ids.length) return out;
  const add = (a: string, b: string) => (out.get(a) ?? out.set(a, new Set()).get(a)!).add(b);
  const rows = await all<{ a: string; b: string }>(
    db,
    `SELECT blocker_id AS a, blocked_id AS b FROM blocks WHERE blocker_id IN (SELECT value FROM json_each(?1))
     UNION SELECT blocker_id, blocked_id FROM blocks WHERE blocked_id IN (SELECT value FROM json_each(?1))`,
    JSON.stringify(ids),
  );
  for (const r of rows) {
    add(r.a, r.b);
    add(r.b, r.a);
  }
  return out;
}

export async function areFriends(db: D1Database, a: string, b: string): Promise<boolean> {
  const [x, y] = a < b ? [a, b] : [b, a];
  return !!(await first(db, "SELECT 1 AS x FROM friendships WHERE user_a = ? AND user_b = ?", x, y));
}

/**
 * teen-by-default:
 * - บล็อกกันฝั่งใดฝั่งหนึ่ง → ไม่ได้
 * - เป็นเพื่อนกัน (#esport-friends · ผู้เยาว์เป็นเพื่อนได้เฉพาะผ่านลิงก์/QR ของตัวเองหรือเซิร์ฟเวอร์เดียวกัน) → ได้
 * - อยู่เซิร์ฟเวอร์เดียวกัน → ได้เฉพาะผู้ใหญ่ทั้งคู่ (ผู้เยาว์/ไม่รู้อายุ = ต้องเป็นเพื่อนก่อน · #chat-pr-sweep-review)
 * - ไม่รู้จักกัน → ได้เฉพาะ ผู้ใหญ่ → ผู้ใหญ่ที่เปิดรับ DM คนแปลกหน้า (teen ไม่มีทางเปิดได้ และ teen ทักคนแปลกหน้าไม่ได้)
 */
export async function canDm(db: D1Database, from: string, to: string, now: number): Promise<boolean> {
  if (from === to) return false;
  if (await isBlockedBetween(db, from, to)) return false;
  if (await areFriends(db, from, to)) return true;
  // ไม่ใช่เพื่อน = คนแปลกหน้า: ผู้เยาว์/ไม่รู้อายุ ปิดเสมอ แม้อยู่เซิร์ฟเวอร์เดียวกัน (CLAUDE.md · #chat-pr-sweep-review 23 ธ.ค.)
  const [a, b] = await Promise.all([safetyOf(db, from), safetyOf(db, to)]);
  if (!a || !b) return false;
  if (ageGroupOf(a.birth_date, now) !== "adult" || ageGroupOf(b.birth_date, now) !== "adult") return false;
  // ผู้ใหญ่ทั้งคู่: เซิร์ฟเวอร์เดียวกัน = ได้ · นอกนั้นต้องเปิดรับคนแปลกหน้า
  if (await sharesServer(db, from, to)) return true;
  return b.allow_stranger_dm === 1;
}

/**
 * #name-tap-dm: แตะชื่อผู้ส่งในห้องกลุ่ม/ช่อง → เปิด DM ได้ไหม (เข้มกว่า canDm — ไม่เปิดช่องทางใหม่ให้คนแปลกหน้าทักเด็ก)
 * - canDm ต้องผ่านก่อน (บล็อก/สถานะบัญชี)
 * - เป็นเพื่อนกัน → ได้
 * - ไม่ใช่เพื่อน: ทั้งสองฝั่งต้องเป็นผู้ใหญ่ (ไม่รู้อายุ = ผู้เยาว์) และปลายทางเปิดรับ DM คนแปลกหน้า
 *   (อยู่เซิร์ฟเวอร์เดียวกันอย่างเดียวไม่พอ — คนที่ปิดรับ DM จะไปหน้าโปรไฟล์แทน)
 */
export async function canDmFromName(db: D1Database, from: string, to: string, now: number): Promise<boolean> {
  if (!(await canDm(db, from, to, now))) return false;
  if (await areFriends(db, from, to)) return true;
  const [a, b] = await Promise.all([safetyOf(db, from), safetyOf(db, to)]);
  if (!a || !b) return false;
  return ageGroupOf(a.birth_date, now) === "adult" && ageGroupOf(b.birth_date, now) === "adult" && b.allow_stranger_dm === 1;
}

export async function isDmMember(db: D1Database, threadId: string, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  return !!(await first(db, "SELECT 1 AS x FROM dm_members WHERE thread_id = ? AND user_id = ?", threadId, userId));
}

// ───────── ห้องแชท (channel / DM) ─────────

export type RoomKind = "channel" | "dm";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseRoom(room: string): { kind: RoomKind; id: string } {
  const [kind, id, extra] = room.split(":");
  if ((kind !== "channel" && kind !== "dm") || !id || extra !== undefined || !UUID_RE.test(id)) {
    throw invalid("invalid_room");
  }
  return { kind, id };
}

export interface RoomAccess {
  room: string;
  kind: RoomKind;
  id: string;
  serverId: string | null;
  /** ลบข้อความคนอื่นได้ (owner/admin ของเซิร์ฟเวอร์) */
  canModerate: boolean;
  /** ส่งข้อความได้ (DM 1:1 ที่บล็อกกัน = อ่านได้แต่ส่งไม่ได้) */
  canPost: boolean;
  /** #msg-pin-star: ปักหมุดในห้องได้ — 1:1 ทั้งคู่ · กลุ่ม = ผู้สร้าง · ห้องเซิร์ฟเวอร์ = ผู้ดูแล */
  canPin: boolean;
  /** ถูกปิดเสียงชั่วคราวถึงเวลานี้ (ms) */
  timeoutUntil?: number | null;
  /** ห้อง 18+ */
  nsfw?: boolean;
  /** เซิร์ฟเวอร์เปิดตัวกรองคำหยาบ (DM เปิดเสมอ) */
  profanityFilter?: boolean;
}

/** ตรวจว่า userId เข้าห้องนี้ได้ไหม → null = ไม่ได้ (ไม่บอกว่าห้องมีอยู่จริงหรือไม่) */
export async function roomAccess(db: D1Database, userId: string | null, room: string): Promise<RoomAccess | null> {
  if (!userId) return null;
  const { kind, id } = parseRoom(room);
  // บัญชีรอผู้ปกครองยินยอม / ถูกระงับ → เข้าห้องไม่ได้ทุกกรณี
  if (!(await isActive(db, userId))) return null;
  if (kind === "channel") {
    const r = await first<{ server_id: string; role: ServerRole; post_policy: string; nsfw: number; timeout_until: number | null; profanity_filter: number; birth_date: string | null }>(
      db,
      `SELECT c.server_id, m.role, c.post_policy, c.nsfw, m.timeout_until, s.profanity_filter, p.birth_date FROM channels c
       JOIN members m ON m.server_id = c.server_id AND m.user_id = ?
       JOIN servers s ON s.id = c.server_id
       JOIN profiles p ON p.id = m.user_id
       WHERE c.id = ?`,
      userId,
      id,
    );
    if (!r) return null;
    // ห้อง 18+: วัยรุ่น (และคนที่ยังไม่ยืนยันอายุ) มองไม่เห็นเลย
    if (r.nsfw === 1 && ageGroupOf(r.birth_date, Date.now()) !== "adult") return null;
    const now = Date.now();
    const timedOut = r.timeout_until !== null && r.timeout_until > now;
    // ห้องประกาศ (post_policy = admins): โพสต์ได้เฉพาะ owner/admin · ถูก timeout = โพสต์ไม่ได้
    return {
      room,
      kind,
      id,
      serverId: r.server_id,
      canModerate: r.role !== "member",
      canPost: !timedOut && (r.post_policy !== "admins" || r.role !== "member"),
      canPin: !timedOut && r.role !== "member",
      timeoutUntil: timedOut ? r.timeout_until : null,
      nsfw: r.nsfw === 1,
      profanityFilter: r.profanity_filter === 1,
    };
  }
  const t = await first<{ is_group: number; created_by: string | null; peer: string | null }>(
    db,
    `SELECT t.is_group, t.created_by,
            (SELECT o.user_id FROM dm_members o WHERE o.thread_id = t.id AND o.user_id <> ? LIMIT 1) AS peer
     FROM dm_threads t JOIN dm_members me ON me.thread_id = t.id AND me.user_id = ?
     WHERE t.id = ?`,
    userId,
    userId,
    id,
  );
  if (!t) return null;
  const blocked = t.is_group === 0 && t.peer ? await isBlockedBetween(db, userId, t.peer) : false;
  return { room, kind, id, serverId: null, canModerate: false, canPost: !blocked, canPin: t.is_group === 1 ? t.created_by === userId : !blocked, profanityFilter: true };
}

/**
 * ห้องที่อ่านได้จากรายการ (กติกาเดียวกับ roomAccess แต่ถามครั้งเดียวทั้งชุด · test เทียบกันทุกกรณี) — ผู้เรียกตรวจ requireActive แล้ว
 */
export async function readableRooms(db: D1Database, userId: string, rooms: string[], now: number): Promise<Set<string>> {
  if (!rooms.length) return new Set();
  const p = await first<{ birth_date: string | null }>(db, "SELECT birth_date FROM profiles WHERE id = ?", userId);
  const rows = await all<{ room: string }>(
    db,
    `SELECT 'dm:' || thread_id AS room FROM dm_members WHERE user_id = ?1 AND thread_id IN (SELECT substr(value, 4) FROM json_each(?2) WHERE value LIKE 'dm:%')
     UNION ALL SELECT 'channel:' || c.id FROM channels c JOIN members m ON m.server_id = c.server_id AND m.user_id = ?1
      WHERE (?3 = 1 OR c.nsfw = 0) AND c.id IN (SELECT substr(value, 9) FROM json_each(?2) WHERE value LIKE 'channel:%')`,
    userId,
    JSON.stringify(rooms),
    ageGroupOf(p?.birth_date ?? null, now) === "adult" ? 1 : 0,
  );
  return new Set(rows.map((r) => r.room));
}

export async function requireRoom(ctx: Ctx, room: string): Promise<RoomAccess> {
  const a = await roomAccess(ctx.db, requireUser(ctx), room);
  if (!a) throw forbidden("room_forbidden");
  return a;
}

// ───────── ไทม์ไลน์ (#timeline · issue #213) ─────────

/**
 * กติกาเดียวของ "ใครเห็นโพสต์" — ฟีด โพสต์เดี่ยว รายงาน (และรูป/ถูกใจ/คอมเมนต์ในอนาคต) ต้องผ่านที่นี่ ตรวจสดทุกครั้ง ไม่แคช
 * เจ้าของเห็นของตัวเอง · คนอื่น: เป็นเพื่อนกันตอนนี้ + ไม่บล็อกกัน + ผู้เขียนใช้งานได้ + ตรงกลุ่มผู้ชม · ไม่มีสาธารณะ (ทุกวัย)
 * #party-post ชนิด "ไปด้วยกัน" (นัดเจอตัวจริง): ผู้ดูต้องยืนยันอายุแล้วและเป็นผู้ใหญ่
 */
export async function visiblePosts(db: D1Database, viewer: string, ids: string[], now = Date.now()): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const r = await db
    .prepare(
      `SELECT p.id FROM json_each(?2) j CROSS JOIN posts p ON p.id = j.value
       WHERE p.deleted_at IS NULL AND (p.author_id = ?1 OR (
         p.audience <> 'me'
         AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = min(?1, p.author_id) AND f.user_b = max(?1, p.author_id))
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?1 AND b.blocked_id = p.author_id)
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = p.author_id AND b.blocked_id = ?1)
         AND EXISTS (SELECT 1 FROM profiles a WHERE a.id = p.author_id AND a.onboarded_at IS NOT NULL AND a.suspended_at IS NULL AND a.parental_consent <> 'required')
         AND CASE p.audience
           WHEN 'friends' THEN 1
           WHEN 'only' THEN EXISTS (SELECT 1 FROM post_people x WHERE x.post_id = p.id AND x.user_id = ?1)
           WHEN 'except' THEN NOT EXISTS (SELECT 1 FROM post_people x WHERE x.post_id = p.id AND x.user_id = ?1)
           ELSE 0 END
         AND (NOT EXISTS (SELECT 1 FROM post_parties y WHERE y.post_id = p.id AND y.kind = 'meet')
              OR EXISTS (SELECT 1 FROM profiles v WHERE v.id = ?1 AND v.birth_date <= ?3))
       ))`,
    )
    .bind(viewer, JSON.stringify(ids), ageCutoff(ADULT_AGE, now))
    .all<{ id: string }>();
  return new Set(r.results.map((x) => x.id));
}
export const canSeePost = async (db: D1Database, viewer: string, id: string) => (await visiblePosts(db, viewer, [id])).has(id);
