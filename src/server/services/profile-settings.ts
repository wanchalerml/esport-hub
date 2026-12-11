/**
 * ตั้งค่าโปรไฟล์ + ความเป็นส่วนตัว (#esport-profile · Kelvin 2 ธ.ค. 2569 01:36)
 * - ชื่อ/แนะนำตัว/สถานะ/ไอดีเกม ผ่านตัวกรองคำหยาบ + ลิงก์ดำ (ชุดเดียวกับแชท)
 * - ห้ามชื่อแอบอ้าง (admin, aaiixz, arena, official, support, mod, ชื่อเกมในเครือ)
 * - ผู้เยาว์: โปรไฟล์/ไอดีเกม เห็นเฉพาะเพื่อน/เซิร์ฟเวอร์เดียวกัน เปิดกว้างกว่านี้ไม่ได้ (teen-by-default)
 * - วันเกิดแก้ไม่ได้ · ไม่มีช่องเบอร์โทร/ที่อยู่/โรงเรียน
 */
import { ageGroupOf, areFriends, isBlockedBetween, requireActive, requireUser, sharesServer } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { AppError, invalid, notFound } from "../errors";
import { blockedHost, loadSafetyLists, maskProfanity } from "../safety/filter";
import { sha256 } from "../auth/crypto";
import { getMyProfile, getPublicProfile } from "./profiles";
import { AVATAR_URL_VERSION, avatarPath, effectiveAvatarMode } from "./avatar-url";
import { showsOnline } from "./presence";
export { AVATAR_URL_VERSION };

export const BIO_MAX = 160;
export const STATUS_MAX = 60;
export const HANDLE_MAX = 40;
export const AVATAR_MAX_BYTES = 200 * 1024;
export const USERNAME_COOLDOWN_MS = 30 * 24 * 3600_000;
export const BANNERS = ["violet", "sunset", "ocean", "forest", "gold", "night"] as const;
export const AVATAR_MIME = ["image/webp", "image/jpeg", "image/png"] as const;
const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

/** คำที่ห้ามอยู่ในชื่อ (กันแอบอ้างทีมงาน/แบรนด์/เกมในเครือ) — เทียบแบบตัดสัญลักษณ์ ตัวพิมพ์เล็ก */
const RESERVED = ["admin", "aaiixz", "arena", "official", "support", "moderator", "mod", "staff", "system", "lumivara", "hashbx", "แอดมิน", "ทีมงาน", "ผู้ดูแล"];
const squash = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[\s._\-]/g, "").replace(/0/g, "o").replace(/1/g, "i");

export function isReservedName(name: string): boolean {
  const s = squash(name);
  return RESERVED.some((r) => (r === "mod" ? /^mod|mod$/.test(s) : s.includes(squash(r))));
}

/** ตัวกรองข้อความโปรไฟล์: ลิงก์ดำ = ปฏิเสธ · คำหยาบ = แทน *** */
async function screen(ctx: Ctx, text: string): Promise<string> {
  const lists = await loadSafetyLists(ctx.db);
  if (blockedHost(text, lists.domains)) throw invalid("blocked_link");
  return maskProfanity(text, lists.words).text;
}

const clean = (s: unknown, max: number): string | null => {
  if (s === null || s === undefined) return null;
  const v = String(s).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (v.length > max) throw invalid("too_long");
  return v || null;
};

export interface ProfileDetails {
  display_name?: string;
  bio?: string | null;
  status_emoji?: string | null;
  status_text?: string | null;
  /** นาทีจนสถานะหมดอายุ · null = ไม่หมด */
  status_minutes?: number | null;
  banner?: string;
}

export async function updateProfileDetails(ctx: Ctx, d: ProfileDetails) {
  const uid = requireUser(ctx);
  await requireActive(ctx);
  const me = await getMyProfile(ctx);
  let display = me.display_name;
  if (d.display_name !== undefined) {
    const v = clean(d.display_name, 40);
    if (!v) throw invalid("invalid_display_name");
    if (isReservedName(v)) throw invalid("reserved_name");
    display = await screen(ctx, v);
  }
  const cur = await first<{ bio: string | null; status_emoji: string | null; status_text: string | null; status_expires_at: number | null; banner: string }>(
    ctx.db,
    "SELECT bio, status_emoji, status_text, status_expires_at, banner FROM profiles WHERE id = ?",
    uid,
  );
  const bio = d.bio === undefined ? cur!.bio : await screenOrNull(ctx, clean(d.bio, BIO_MAX));
  const emoji = d.status_emoji === undefined ? cur!.status_emoji : clean(d.status_emoji, 16);
  if (emoji && /[\p{L}\p{N}]/u.test(emoji.replace(/\p{Extended_Pictographic}|‍|️/gu, ""))) throw invalid("invalid_emoji");
  const stext = d.status_text === undefined ? cur!.status_text : await screenOrNull(ctx, clean(d.status_text, STATUS_MAX));
  let expires = cur!.status_expires_at;
  if (d.status_minutes !== undefined || d.status_text !== undefined || d.status_emoji !== undefined) {
    const m = d.status_minutes;
    if (m !== null && m !== undefined && (!Number.isFinite(m) || m < 1 || m > 60 * 24 * 7)) throw invalid("invalid_expiry");
    expires = m ? ctx.now() + Math.round(m) * 60_000 : null;
  }
  const banner = d.banner === undefined ? cur!.banner : (BANNERS as readonly string[]).includes(d.banner) ? d.banner : null;
  if (!banner) throw invalid("invalid_banner");
  await run(
    ctx.db,
    `UPDATE profiles SET display_name = ?, bio = ?, status_emoji = ?, status_text = ?, status_expires_at = ?, banner = ?, updated_at = ? WHERE id = ?`,
    display,
    bio,
    emoji,
    stext,
    emoji || stext ? expires : null,
    banner,
    ctx.now(),
    uid,
  );
  return myProfileSettings(ctx);
}

async function screenOrNull(ctx: Ctx, v: string | null) {
  return v ? screen(ctx, v) : null;
}

/** เปลี่ยน @username ได้ 1 ครั้ง / 30 วัน (ลิงก์เพื่อน/QR ใช้ token ไม่ผูกชื่อ → ยังใช้ได้) */
export async function changeUsername(ctx: Ctx, raw: string) {
  const uid = requireUser(ctx);
  await requireActive(ctx);
  const username = String(raw ?? "").trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw invalid("invalid_username");
  if (isReservedName(username)) throw invalid("reserved_name");
  const row = await first<{ username: string | null; username_changed_at: number | null }>(ctx.db, "SELECT username, username_changed_at FROM profiles WHERE id = ?", uid);
  if (row?.username === username) return myProfileSettings(ctx);
  if (row?.username_changed_at && ctx.now() - row.username_changed_at < USERNAME_COOLDOWN_MS) {
    throw new AppError("username_cooldown", 429);
  }
  const taken = await first(ctx.db, "SELECT 1 AS x FROM profiles WHERE username = ? AND id <> ?", username, uid);
  if (taken) throw invalid("username_taken");
  await run(ctx.db, "UPDATE profiles SET username = ?, username_changed_at = ?, updated_at = ? WHERE id = ?", username, ctx.now(), ctx.now(), uid);
  return myProfileSettings(ctx);
}

/** รูปโปรไฟล์: ตัวอักษร · รูปจาก Google (ถ้ามี) · อัปโหลด */
export async function setAvatarMode(ctx: Ctx, mode: string) {
  const uid = requireUser(ctx);
  if (mode !== "letter" && mode !== "google" && mode !== "upload") throw invalid("invalid_avatar_mode");
  const me = await getMyProfile(ctx);
  if (mode === "google" && !me.google_avatar_url) throw invalid("no_google_avatar");
  if (mode === "upload" && !(await first(ctx.db, "SELECT 1 AS x FROM avatars WHERE user_id = ?", uid))) throw invalid("no_upload");
  await run(ctx.db, "UPDATE profiles SET avatar_mode = ?, avatar_mode_set = 1, updated_at = ? WHERE id = ?", mode, ctx.now(), uid);
  return myProfileSettings(ctx);
}

/** ตรวจหัวไฟล์จริง (ไม่เชื่อ Content-Type อย่างเดียว) */
function sniff(b: Uint8Array): (typeof AVATAR_MIME)[number] | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export async function uploadAvatar(ctx: Ctx, body: ArrayBuffer) {
  const uid = requireUser(ctx);
  await requireActive(ctx);
  const bytes = new Uint8Array(body);
  if (bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES) throw invalid("avatar_too_large");
  const mime = sniff(bytes);
  if (!mime) throw invalid("invalid_image");
  // token ใหม่ทุกครั้ง = URL ใหม่ (cache เก่าไม่ค้าง · URL เดาไม่ได้)
  const token = (await sha256(`${uid}:${ctx.now()}:${crypto.randomUUID()}`)).slice(0, 32);
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO avatars (user_id, token, mime, data, bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, mime = excluded.mime, data = excluded.data, bytes = excluded.bytes, updated_at = excluded.updated_at`,
      )
      .bind(uid, token, mime, bytes, bytes.length, ctx.now()),
    ctx.db.prepare("UPDATE profiles SET avatar_mode = 'upload', avatar_mode_set = 1, updated_at = ? WHERE id = ?").bind(ctx.now(), uid),
  ]);
  return myProfileSettings(ctx);
}

/** เสิร์ฟรูปตาม token (URL ลับ · cache สาธารณะผ่าน Cloudflare = สแกน CSAM แบบเดียวกับรูปแนบ) */
export async function avatarByToken(db: D1Database, token: string): Promise<{ mime: string; data: Uint8Array<ArrayBuffer> } | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const a = await first<{ mime: string; data: ArrayBuffer | ArrayBufferView | number[] }>(db, "SELECT mime, data FROM avatars WHERE token = ?", token);
  if (!a) return null;
  // #chat-avatar-blank: D1 คืน BLOB เป็น number[] (ไม่ใช่ ArrayBuffer) → ห่อเป็นไบต์เสมอ (แบบ support-media)
  const d = a.data;
  const data: Uint8Array<ArrayBuffer> = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d);
  return { mime: a.mime, data };
}

export async function deleteAvatar(ctx: Ctx) {
  const uid = requireUser(ctx);
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM avatars WHERE user_id = ?").bind(uid),
    ctx.db.prepare("UPDATE profiles SET avatar_mode = 'letter', avatar_mode_set = 0, updated_at = ? WHERE id = ? AND avatar_mode = 'upload'").bind(ctx.now(), uid),
  ]);
  return myProfileSettings(ctx);
}

type Vis = "everyone" | "friends" | "hidden";
export async function setGameHandle(ctx: Ctx, gameId: string, handleRaw: string | null, visRaw: string) {
  const uid = requireUser(ctx);
  await requireActive(ctx);
  const me = await getMyProfile(ctx);
  if (!(await first(ctx.db, "SELECT 1 AS x FROM games WHERE id = ?", gameId))) throw invalid("invalid_game");
  const handle = clean(handleRaw, HANDLE_MAX);
  if (!handle) {
    await run(ctx.db, "DELETE FROM game_handles WHERE user_id = ? AND game_id = ?", uid, gameId);
    return myProfileSettings(ctx);
  }
  if (!["everyone", "friends", "hidden"].includes(visRaw)) throw invalid("invalid_visibility");
  // ผู้เยาว์เปิดให้ทุกคนเห็นไม่ได้
  const vis: Vis = visRaw === "everyone" && me.age_group !== "adult" ? "friends" : (visRaw as Vis);
  const safe = await screen(ctx, handle);
  await run(
    ctx.db,
    `INSERT INTO game_handles (user_id, game_id, handle, visibility, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, game_id) DO UPDATE SET handle = excluded.handle, visibility = excluded.visibility, updated_at = excluded.updated_at`,
    uid,
    gameId,
    safe,
    vis,
    ctx.now(),
  );
  return myProfileSettings(ctx);
}

export interface PrivacyPatch {
  profile_visibility?: string;
  show_online?: boolean;
  show_playing?: boolean;
  read_receipts?: boolean;
}
export async function setPrivacy(ctx: Ctx, p: PrivacyPatch) {
  const uid = requireUser(ctx);
  const me = await getMyProfile(ctx);
  const cur = (await first<{ profile_visibility: string; show_online: number; show_playing: number; read_receipts: number }>(
    ctx.db,
    "SELECT profile_visibility, show_online, show_playing, read_receipts FROM profiles WHERE id = ?",
    uid,
  ))!;
  let vis = p.profile_visibility ?? cur.profile_visibility;
  if (vis !== "everyone" && vis !== "friends") throw invalid("invalid_visibility");
  if (me.age_group !== "adult") vis = "friends"; // teen-by-default
  await run(
    ctx.db,
    // #presence-status: เลือกเองครั้งแรก = show_online_set (ผู้เยาว์ค่าเริ่มซ่อนจนกว่าจะเปิดเอง)
    "UPDATE profiles SET profile_visibility = ?, show_online = ?, show_online_set = CASE WHEN ? THEN 1 ELSE show_online_set END, show_playing = ?, read_receipts = ?, updated_at = ? WHERE id = ?",
    vis,
    (p.show_online ?? cur.show_online === 1) ? 1 : 0,
    p.show_online !== undefined ? 1 : 0,
    (p.show_playing ?? cur.show_playing === 1) ? 1 : 0,
    (p.read_receipts ?? cur.read_receipts === 1) ? 1 : 0,
    ctx.now(),
    uid,
  );
  return myProfileSettings(ctx);
}

/** ค่าที่ตั้งไว้ของตัวเอง (หน้า /settings) */
export async function myProfileSettings(ctx: Ctx) {
  const uid = requireUser(ctx);
  const me = await getMyProfile(ctx);
  const [p, handles, avatar] = await Promise.all([
    first<{ bio: string | null; status_emoji: string | null; status_text: string | null; status_expires_at: number | null; banner: string; avatar_mode: string; avatar_mode_set: number; username_changed_at: number | null; profile_visibility: string; show_online: number; show_online_set: number; show_playing: number; read_receipts: number }>(
      ctx.db,
      "SELECT bio, status_emoji, status_text, status_expires_at, banner, avatar_mode, avatar_mode_set, username_changed_at, profile_visibility, show_online, show_online_set, show_playing, read_receipts FROM profiles WHERE id = ?",
      uid,
    ),
    all<{ game_id: string; name: string; handle: string; visibility: Vis }>(
      ctx.db,
      "SELECT h.game_id, g.name, h.handle, h.visibility FROM game_handles h JOIN games g ON g.id = h.game_id WHERE h.user_id = ? ORDER BY g.name",
      uid,
    ),
    first<{ token: string }>(ctx.db, "SELECT token FROM avatars WHERE user_id = ?", uid),
  ]);
  const minor = me.age_group !== "adult";
  return {
    id: uid,
    username: me.username,
    display_name: me.display_name,
    minor,
    google_avatar: me.google_avatar_url,
    upload_avatar: avatar ? avatarPath(avatar.token) : null,
    avatar: avatarOf(effectiveAvatarMode(p!.avatar_mode, p!.avatar_mode_set, me.google_avatar_url), me.google_avatar_url, avatar?.token ?? null),
    avatar_mode: effectiveAvatarMode(p!.avatar_mode, p!.avatar_mode_set, me.google_avatar_url),
    bio: p!.bio,
    status: liveStatus(p!, ctx.now()),
    status_expires_at: p!.status_expires_at,
    banner: p!.banner,
    username_next_change_at: p!.username_changed_at ? p!.username_changed_at + USERNAME_COOLDOWN_MS : null,
    profile_visibility: minor ? "friends" : p!.profile_visibility,
    show_online: p!.show_online === 1 && (p!.show_online_set === 1 || !minor), // #presence-status: ผู้เยาว์ค่าเริ่มซ่อน
    show_playing: p!.show_playing === 1,
    read_receipts: p!.read_receipts === 1,
    handles,
  };
}

/** #avatar-fix ข: แถบชวนใช้รูป Google (กดข้ามได้) — คืน URL รูปเมื่อมีรูป Google แต่ตอนนี้แสดงเป็นตัวอักษร */
export async function avatarNudge(ctx: Ctx): Promise<string | null> {
  const uid = requireUser(ctx);
  const p = await first<{ avatar_mode: string; avatar_mode_set: number; avatar_url: string | null }>(ctx.db, "SELECT avatar_mode, avatar_mode_set, avatar_url FROM profiles WHERE id = ?", uid);
  if (!p?.avatar_url || effectiveAvatarMode(p.avatar_mode, p.avatar_mode_set, p.avatar_url) !== "letter") return null;
  return p.avatar_url;
}

function avatarOf(mode: string, google: string | null, token: string | null): string | null {
  if (mode === "upload" && token) return avatarPath(token);
  if (mode === "google" && google) return google;
  return null;
}

function liveStatus(p: { status_emoji: string | null; status_text: string | null; status_expires_at: number | null }, now: number) {
  if (!p.status_emoji && !p.status_text) return null;
  if (p.status_expires_at && p.status_expires_at <= now) return null;
  return { emoji: p.status_emoji, text: p.status_text };
}

/**
 * ใครดูโปรไฟล์เต็มได้: ตัวเอง · ไม่ได้บล็อกกัน และ (ตั้ง "ทุกคน" และเป็นผู้ใหญ่) หรือเป็นเพื่อน/อยู่เซิร์ฟเวอร์เดียวกัน
 * ผู้เยาว์ = เพื่อน/เซิร์ฟเวอร์เดียวกันเสมอ
 */
export async function canViewProfile(ctx: Ctx, targetId: string, opts: { asStranger?: boolean } = {}): Promise<{ full: boolean; friend: boolean }> {
  const viewer = requireUser(ctx);
  if (viewer === targetId && !opts.asStranger) return { full: true, friend: true };
  // บล็อกกันอยู่ = เห็นแค่ชื่อ (ยังกดเลิกบล็อกจากหน้าโปรไฟล์ได้)
  if (viewer !== targetId && (await isBlockedBetween(ctx.db, viewer, targetId))) return { full: false, friend: false };
  const t = await first<{ profile_visibility: string; birth_date: string | null }>(ctx.db, "SELECT profile_visibility, birth_date FROM profiles WHERE id = ?", targetId);
  if (!t) throw notFound();
  const friend = !opts.asStranger && viewer !== targetId && (await areFriends(ctx.db, viewer, targetId));
  const close = friend || (!opts.asStranger && viewer !== targetId && (await sharesServer(ctx.db, viewer, targetId)));
  const minor = (await getAgeGroup(ctx, targetId)) !== "adult";
  return { full: close || (!minor && t.profile_visibility === "everyone"), friend };
}

async function getAgeGroup(ctx: Ctx, id: string) {
  const r = await first<{ birth_date: string | null }>(ctx.db, "SELECT birth_date FROM profiles WHERE id = ?", id);
  return ageGroupOf(r?.birth_date ?? null, ctx.now());
}

/** โปรไฟล์ที่คนอื่นเห็น (และปุ่ม "ดูแบบที่คนอื่นเห็น" = asStranger) — ไม่คืน birth_date/อายุเด็ดขาด */
export async function profileView(ctx: Ctx, targetId: string, opts: { asStranger?: boolean } = {}) {
  const base = await getPublicProfile(ctx, targetId);
  const access = await canViewProfile(ctx, targetId, opts);
  const p = (await first<{ bio: string | null; status_emoji: string | null; status_text: string | null; status_expires_at: number | null; banner: string; avatar_mode: string; avatar_mode_set: number; avatar_url: string | null; show_playing: number }>(
    ctx.db,
    "SELECT bio, status_emoji, status_text, status_expires_at, banner, avatar_mode, avatar_mode_set, avatar_url, show_playing FROM profiles WHERE id = ?",
    targetId,
  ))!;
  const tok = await first<{ token: string }>(ctx.db, "SELECT token FROM avatars WHERE user_id = ?", targetId);
  const visibleHandles = access.full
    ? await all<{ game_id: string; name: string; handle: string }>(
        ctx.db,
        `SELECT h.game_id, g.name, h.handle FROM game_handles h JOIN games g ON g.id = h.game_id
         WHERE h.user_id = ? AND (h.visibility = 'everyone' OR (h.visibility = 'friends' AND ?)) ORDER BY g.name`,
        targetId,
        access.friend || (ctx.userId === targetId && !opts.asStranger) ? 1 : 0,
      )
    : [];
  return {
    id: base.id,
    username: base.username,
    display_name: base.display_name,
    country_zone: base.country_zone,
    banner: p.banner,
    avatar: avatarOf(effectiveAvatarMode(p.avatar_mode, p.avatar_mode_set, p.avatar_url), p.avatar_url, tok?.token ?? null),
    full: access.full,
    bio: access.full ? p.bio : null,
    status: access.full ? liveStatus(p, ctx.now()) : null,
    show_playing: access.full && p.show_playing === 1,
    handles: visibleHandles,
  };
}

/** หน้าบัญชี: อีเมล + บัญชีที่ใช้ล็อกอิน (ของตัวเองเท่านั้น) */
export async function myAccount(ctx: Ctx) {
  const uid = requireUser(ctx);
  const [user, providers] = await Promise.all([
    first<{ email: string | null }>(ctx.db, "SELECT email FROM users WHERE id = ?", uid),
    all<{ provider: string; created_at: number }>(ctx.db, "SELECT provider, created_at FROM auth_accounts WHERE user_id = ? ORDER BY created_at", uid),
  ]);
  return { email: user?.email ?? null, providers };
}

/** ปิด "แสดงสถานะออนไลน์" (หรือผู้เยาว์ที่ยังไม่เปิดเอง) = ไม่อยู่ในรายชื่อออนไลน์ของห้อง (DO ยังรู้เพื่อส่งสายได้) */
export async function hidesOnline(db: D1Database, uid: string, now = Date.now()): Promise<boolean> {
  return !(await showsOnline(db, uid, now));
}
