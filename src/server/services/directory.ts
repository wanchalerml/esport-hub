/** ข้อมูลประกอบหน้า UI เฟส 1: ตัวอย่างลิงก์เชิญ, รายชื่อคนที่ทัก DM ได้, ข้อมูลห้องแชท, สถานะบล็อก, ตัวนับคำขอ */
import { ageGroupOf, isActive, requireActive, requireAppAdmin, requireRoom, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { notFound } from "../errors";
import { FREE_DAILY_REQUESTS, accountUsage, utcDay } from "../usage";
import { aiUsageToday } from "../translate/core";
import { fileLimits, filesAllowedIn, mayReceiveFile, storageReport } from "./files";
import { avatarSql } from "./avatar-url";

export interface PersonLite {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

/** ตัวอย่างลิงก์เชิญ (ชื่อเซิร์ฟเวอร์ + จำนวนสมาชิก) — ไม่บอกอะไรถ้าลิงก์ใช้ไม่ได้ */
export async function invitePreview(ctx: Ctx, code: string) {
  requireUser(ctx);
  const r = await first<{ server_id: string; name: string; description: string | null; member_count: number; country_zone: string }>(
    ctx.db,
    `SELECT s.id AS server_id, s.name, s.description, s.member_count, s.country_zone
     FROM invites i JOIN servers s ON s.id = i.server_id
     WHERE i.code = ? AND i.revoked_at IS NULL AND (i.expires_at IS NULL OR i.expires_at > ?)
       AND (i.max_uses IS NULL OR i.uses < i.max_uses)`,
    code,
    ctx.now(),
  );
  if (!r) throw notFound("invite_invalid");
  return r;
}

/** คนที่อยู่เซิร์ฟเวอร์เดียวกัน (ทัก DM / ชวนเข้ากลุ่ม DM ได้) · ไม่รวมคนที่บล็อกกัน/บัญชีไม่ active */
export async function listContacts(ctx: Ctx): Promise<PersonLite[]> {
  const uid = await requireActive(ctx);
  return all<PersonLite>(
    ctx.db,
    `SELECT DISTINCT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url
     FROM members me JOIN members m ON m.server_id = me.server_id AND m.user_id <> me.user_id
     JOIN profiles p ON p.id = m.user_id
     WHERE me.user_id = ?1 AND p.onboarded_at IS NOT NULL AND p.parental_consent <> 'required' AND p.suspended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?1))
     ORDER BY coalesce(p.display_name, p.username) LIMIT 300`,
    uid,
  );
}

export interface RoomInfo {
  room: string;
  kind: "channel" | "dm";
  title: string;
  serverId: string | null;
  serverName: string | null;
  canModerate: boolean;
  canPost: boolean;
  /** #msg-pin-star: ปักหมุดในห้องได้ */
  canPin: boolean;
  isGroup: boolean;
  /** คนที่อาจเป็นผู้เขียนข้อความในห้อง (แสดงชื่อแทน id) */
  people: PersonLite[];
  /** ผู้ดูเป็นวัยรุ่น → ลิงก์/รูปจากคนนอก trusted ถูกซ่อน/เบลอ */
  viewerTeen: boolean;
  /** คนที่อยู่เซิร์ฟเวอร์เดียวกับผู้ดู (ห้องในเซิร์ฟเวอร์ = ทุกคน) */
  trusted: string[];
  /** เพื่อนของผู้ดูที่อยู่ในห้องนี้ (#links-tap-outside: ลิงก์จากเพื่อนเปิดได้ทันที) · ห้องในเซิร์ฟเวอร์ = ว่าง เพราะ trusted ครบแล้ว */
  friends: string[];
  nsfw: boolean;
  /** รูปแนบใช้ URL สุ่ม /m/ (MEDIA_CAPABILITY_URLS) */
  capabilityMedia: boolean;
  /** ไฟล์แนบ (#esport-files): ห้องนี้เปิดให้แนบไฟล์ไหม · ขนาดสูงสุด · อายุไฟล์ (วัน) */
  files: { allowed: boolean; maxBytes: number; ttlDays: number };
  /** ผู้ดูเป็นผู้เยาว์: ไฟล์จากคนเหล่านี้ (ไม่ใช่เพื่อน/ไม่อยู่เซิร์ฟเวอร์เดียวกัน) ถูกซ่อน */
  filesHiddenFrom: string[];
  /** #chat-video-p2p: มีปุ่มส่งวิดีโอตรง (DM 1:1 กับเพื่อน + สวิตช์เปิด) · สิทธิ์จริงตรวจตอนขอส่ง */
  video: boolean;
}

function filesInfo(ctx: Ctx, allowed: boolean) {
  const l = fileLimits(ctx.env);
  return { allowed, maxBytes: l.maxBytes, ttlDays: Math.round(l.ttlMs / 86_400_000) };
}

export async function roomInfo(ctx: Ctx, room: string): Promise<RoomInfo> {
  const a = await requireRoom(ctx, room);
  if (a.kind === "channel") {
    const c = await first<{ name: string; server_name: string }>(
      ctx.db,
      "SELECT c.name, s.name AS server_name FROM channels c JOIN servers s ON s.id = c.server_id WHERE c.id = ?",
      a.id,
    );
    const people = await all<PersonLite>(
      ctx.db,
      `SELECT p.id, p.username, coalesce(m.nickname, p.display_name) AS display_name, ${avatarSql()} AS avatar_url
       FROM members m JOIN profiles p ON p.id = m.user_id WHERE m.server_id = ? LIMIT 1000`,
      a.serverId,
    );
    return {
      room,
      kind: "channel",
      title: `#${c?.name ?? ""}`,
      serverId: a.serverId,
      serverName: c?.server_name ?? null,
      canModerate: a.canModerate,
      canPost: a.canPost,
      canPin: a.canPin,
      isGroup: false,
      people,
      viewerTeen: await isTeen(ctx),
      trusted: people.map((p) => p.id),
      friends: [],
      nsfw: !!a.nsfw,
      capabilityMedia: ctx.env.MEDIA_CAPABILITY_URLS === "1",
      files: filesInfo(ctx, await filesAllowedIn(ctx.db, "channel", a.id)),
      filesHiddenFrom: [],
      video: false,
    };
  }
  const uid = requireUser(ctx);
  const t = await first<{ is_group: number; name: string | null }>(ctx.db, "SELECT is_group, name FROM dm_threads WHERE id = ?", a.id);
  const people = await all<PersonLite>(
    ctx.db,
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url FROM dm_members d JOIN profiles p ON p.id = d.user_id WHERE d.thread_id = ?`,
    a.id,
  );
  const others = people.filter((p) => p.id !== uid);
  const title = t?.name ?? (others.map((p) => p.display_name ?? p.username ?? "?").join(", ") || "DM");
  const trusted = await all<{ id: string }>(
    ctx.db,
    `SELECT DISTINCT m2.user_id AS id FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id WHERE m1.user_id = ?`,
    uid,
  );
  const friends = await all<{ id: string }>(
    ctx.db,
    `SELECT d.user_id AS id FROM dm_members d JOIN friendships f ON f.user_a = min(?1, d.user_id) AND f.user_b = max(?1, d.user_id) WHERE d.thread_id = ?2`,
    uid,
    a.id,
  );
  return {
    room,
    kind: "dm",
    title,
    serverId: null,
    serverName: null,
    canModerate: false,
    canPost: a.canPost,
    canPin: a.canPin,
    isGroup: t?.is_group === 1,
    people,
    viewerTeen: await isTeen(ctx),
    trusted: [uid, ...trusted.map((x) => x.id)],
    friends: friends.map((x) => x.id),
    nsfw: false,
    capabilityMedia: ctx.env.MEDIA_CAPABILITY_URLS === "1",
    files: filesInfo(ctx, true),
    filesHiddenFrom: await hiddenFileAuthors(ctx, uid, others.map((p) => p.id)),
    video: ctx.env.CHAT_VIDEO_ENABLED === "1" && t?.is_group === 0 && a.canPost && others.length === 1 && friends.some((x) => x.id === others[0].id),
  };
}

async function hiddenFileAuthors(ctx: Ctx, uid: string, ids: string[]): Promise<string[]> {
  if (!(await isTeen(ctx))) return [];
  const out: string[] = [];
  for (const id of ids.slice(0, 50)) if (!(await mayReceiveFile(ctx, uid, id))) out.push(id);
  return out;
}

async function isTeen(ctx: Ctx): Promise<boolean> {
  const p = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", ctx.userId);
  return ageGroupOf(p?.birth_date ?? null, ctx.now()) !== "adult";
}

/** สถานะระหว่างผู้ใช้ปัจจุบันกับอีกคน (หน้าโปรไฟล์) */
export async function relationTo(ctx: Ctx, otherId: string) {
  const uid = requireUser(ctx);
  const [iBlocked, shared] = await Promise.all([
    first(ctx.db, "SELECT 1 AS x FROM blocks WHERE blocker_id = ? AND blocked_id = ?", uid, otherId),
    first(ctx.db, "SELECT 1 AS x FROM members a JOIN members b ON b.server_id = a.server_id WHERE a.user_id = ? AND b.user_id = ? LIMIT 1", uid, otherId),
  ]);
  return { iBlocked: !!iBlocked, sharesServer: !!shared, otherActive: await isActive(ctx.db, otherId) };
}

/** ตัวนับคำขอ (หน้าแอดมิน) */
export async function usageReport(ctx: Ctx) {
  await requireAppAdmin(ctx);
  const days = await all<{ day: string; worker: string; requests: number }>(
    ctx.db,
    "SELECT day, worker, requests FROM usage_daily ORDER BY day DESC LIMIT 14",
  );
  const today = utcDay(ctx.now());
  return {
    limit: FREE_DAILY_REQUESTS,
    today,
    self: days,
    selfToday: days.filter((d) => d.day === today).reduce((n, d) => n + d.requests, 0),
    account: await accountUsage(ctx.env, ctx.now()),
    // #esport-translate: neurons ของ Workers AI วันนี้ (ประมาณการจากการแปลของแอปนี้ · โควตาฟรีใช้ร่วมทั้งบัญชี)
    ai: await aiUsageToday(ctx.db, ctx.now()),
    // #esport-files: พื้นที่ไฟล์แนบใน DO ทั้งบัญชี (ประมาณการ) เทียบโควตาฟรี 5 GB
    files: await storageReport(ctx.db),
  };
}
