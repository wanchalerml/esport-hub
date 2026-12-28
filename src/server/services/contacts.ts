/**
 * แชร์คอนแทค (#contact-card · issue #206 PR B)
 * คอนแทค = โปรไฟล์ใน AaiixZ เท่านั้น (ไม่ใช่เบอร์/สมุดโทรศัพท์) · ข้อความเก็บแค่ user id · ชื่อ/รูปดึงสดตอนแสดง
 * การ์ดไม่ใช่ทางลัด: เพิ่มเพื่อนผ่าน sendFriendRequest เดิมทุกกติกา (ถามอายุ · ผู้เยาว์ · บล็อก · ปิดรับคำขอ)
 * ผู้ดูขอข้อมูลการ์ดด้วย ห้อง + id ข้อความ (อ่าน user id จาก DO เอง) → ส่ง user id มั่ว ๆ ไล่ดูโปรไฟล์ไม่ได้
 */
import { ageGroupOf, areFriends, isActive, isBlockedBetween, requireActive, requireRoom } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { isLocale } from "@/i18n/dict";
import { loadLocale } from "@/i18n/load";
import { avatarSql } from "./avatar-url";
import { sendFriendRequest } from "./friends";

/**
 * นโยบายจุดเดียว (แก้ 28 ธ.ค. 2569 · Kelvin ac5 ผ่อนกฎในแชทแผน v55) — เปลี่ยนนโยบายแก้ที่นี่ที่เดียว
 * - self: แชร์การ์ดตัวเองได้เสมอ
 * - others: คนอื่นแชร์/ส่งต่อได้เมื่อเป็นเพื่อนกับเจ้าของการ์ด (requireFriendship) และเจ้าของไม่ได้ปิดตั้งค่า
 * - unknownAgeShareable: ยังไม่ใส่วันเกิด = แชร์ได้ (ข้อยกเว้นเฉพาะคอนแทค · กติกาอื่นยังถือ unknown = ผู้เยาว์)
 * - minorShareableByOthers: ใส่วันเกิดแล้ว < 18 = คนอื่นแชร์/ส่งต่อไม่ได้ (เจ้าตัวแชร์ของตัวเองได้)
 */
export const CONTACT_POLICY = {
  requireFriendship: true,
  unknownAgeShareable: true,
  minorShareableByOthers: false,
} as const;

/** ส่งได้สูงสุดกี่ห้องต่อครั้ง (เท่าส่งต่อ) · คอนแทคครั้งละ 1 คน */
export const CONTACT_MAX_ROOMS = 5;
const NONCE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const stubOf = (ctx: Ctx, room: string) => ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));

interface Target {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  birth_date: string | null;
  contact_share: number;
  onboarded_at: number | null;
}
async function targetOf(ctx: Ctx, id: string): Promise<Target | null> {
  if (typeof id !== "string" || !id) return null;
  const t = await first<Target>(
    ctx.db,
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url, p.birth_date, p.contact_share, p.onboarded_at FROM profiles p WHERE p.id = ?`,
    id,
  );
  if (!t?.onboarded_at || !(await isActive(ctx.db, id))) return null; // ถูกลบ/ระงับ/รอยินยอม = ไม่พบ
  return t;
}

/** เจ้าของการ์ดยอมให้คนอื่นส่งการ์ดตัวเองไหม (ตั้งค่า + อายุ) — ผลรวมเดียว ผู้ใช้แยกไม่ออกว่าเพราะอะไร */
function ownerAllowsOthers(t: Target, now: number): boolean {
  if (t.contact_share !== 1) return false;
  const g = ageGroupOf(t.birth_date, now);
  if (g === "adult") return true;
  if (g === "unknown") return CONTACT_POLICY.unknownAgeShareable;
  return CONTACT_POLICY.minorShareableByOthers;
}

/** sharer ส่ง/ส่งต่อการ์ดของ target ได้ไหม (ตรวจทุกครั้งที่ส่งและส่งต่อ) */
export async function mayShareContact(ctx: Ctx, sharer: string, target: Target | string): Promise<boolean> {
  const t = typeof target === "string" ? await targetOf(ctx, target) : target;
  if (!t) return false;
  if (t.id === sharer) return true;
  if (await isBlockedBetween(ctx.db, sharer, t.id)) return false;
  if (CONTACT_POLICY.requireFriendship && !(await areFriends(ctx.db, sharer, t.id))) return false;
  return ownerAllowsOthers(t, ctx.now());
}

export interface ShareableContact {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  self: boolean;
  /** false = ขึ้นจาง "ให้เขาส่งคอนแทคเอง" (ไม่บอกเหตุผล) */
  shareable: boolean;
}

/** รายชื่อที่เลือกส่งได้: ตัวเอง + เพื่อน (ไม่มีวันเกิด/อายุในคำตอบ) */
export async function shareableContacts(ctx: Ctx): Promise<ShareableContact[]> {
  const uid = await requireActive(ctx);
  const me = await targetOf(ctx, uid);
  const rows = await all<Target>(
    ctx.db,
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url, p.birth_date, p.contact_share, p.onboarded_at
     FROM friendships f JOIN profiles p ON p.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
     WHERE (f.user_a = ?1 OR f.user_b = ?1) AND p.onboarded_at IS NOT NULL AND p.suspended_at IS NULL AND p.parental_consent <> 'required'
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?1 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?1))
     ORDER BY lower(coalesce(p.display_name, p.username))`,
    uid,
  );
  const pick = (t: Target, self: boolean, shareable: boolean): ShareableContact => ({ id: t.id, username: t.username, display_name: t.display_name, avatar_url: t.avatar_url, self, shareable });
  const out: ShareableContact[] = me ? [pick(me, true, true)] : [];
  for (const r of rows) out.push(pick(r, false, ownerAllowsOthers(r, ctx.now())));
  return out;
}

/** ข้อความสำรองของคอนแทค (หน้าเก่า/รายการแชท/push) ตามภาษาของผู้ส่ง */
async function fallbackText(ctx: Ctx, uid: string): Promise<string> {
  const p = await first<{ locale: string | null }>(ctx.db, "SELECT coalesce(ui_locale, locale) AS locale FROM profiles WHERE id = ?", uid);
  const l = p?.locale && isLocale(p.locale) ? p.locale : "th";
  return (await loadLocale(l)).u.contact.fallback;
}

export type ContactShareResult = { room: string; ok: true; id: string } | { room: string; ok: false; error: string };

function codeOf(e: unknown): string {
  if (e instanceof AppError) return e.code;
  const m = e instanceof Error ? e.message : "";
  return /^[a-z_]{3,40}$/.test(m) ? m : "contact_failed";
}

/** ส่งคอนแทค 1 คนไป 1–5 ห้อง (ปุ่ม + ในห้อง = ห้องเดียว · ปุ่ม "แชร์คอนแทค" ในโปรไฟล์ = เลือกห้อง) */
export async function shareContact(ctx: Ctx, input: { contact_id: string; to: { room: string; nonce: string }[] }): Promise<{ results: ContactShareResult[] }> {
  const uid = await requireActive(ctx);
  if (typeof input?.contact_id !== "string" || !Array.isArray(input.to)) throw invalid("invalid_contact");
  const targets = input.to.filter((t, i, a) => t && typeof t.room === "string" && a.findIndex((x) => x?.room === t.room) === i);
  if (targets.length < 1 || targets.length > CONTACT_MAX_ROOMS) throw invalid("contact_rooms");
  if (targets.some((t) => typeof t.nonce !== "string" || !NONCE_RE.test(t.nonce))) throw invalid("invalid_nonce");
  if (!(await mayShareContact(ctx, uid, input.contact_id))) throw forbidden("contact_not_shareable");
  const content = await fallbackText(ctx, uid);
  const results: ContactShareResult[] = [];
  for (const t of targets) {
    try {
      const a = await requireRoom(ctx, t.room);
      if (!a.canPost) throw forbidden(a.timeoutUntil ? "timed_out" : a.kind === "channel" ? "announcements_only" : "blocked");
      const m = await stubOf(ctx, a.room).sendMessage(a.room, uid, { nonce: t.nonce, content }, { contact: input.contact_id });
      results.push({ room: t.room, ok: true, id: m.id });
    } catch (e) {
      results.push({ room: t.room, ok: false, error: codeOf(e) });
    }
  }
  return { results };
}

export type ContactRelation = "self" | "friends" | "pending_out" | "pending_in" | "can_request";
export type ContactCard =
  | { state: "ok"; user: { id: string; username: string | null; display_name: string | null; avatar_url: string | null }; relation: ContactRelation }
  | { state: "gone" };

/** การ์ดที่ผู้ดูเห็นได้ไหม: เจ้าของยังอยู่ · ไม่บล็อกกับผู้ดู · ส่งโดยคนอื่น = เจ้าของยังยอม (อายุ/ตั้งค่า) และไม่บล็อกผู้ส่ง */
async function visibleCard(ctx: Ctx, viewer: string, room: string, msgId: string): Promise<Target | null> {
  if (typeof msgId !== "string" || !msgId) throw invalid("invalid_contact");
  const a = await requireRoom(ctx, room);
  let ref: { author: string; contact: string };
  try {
    ref = await stubOf(ctx, a.room).contactOf(a.room, viewer, msgId);
  } catch {
    return null;
  }
  const t = await targetOf(ctx, ref.contact);
  if (!t) return null;
  if (t.id !== viewer && (await isBlockedBetween(ctx.db, viewer, t.id))) return null;
  if (ref.author !== t.id) {
    if (!ownerAllowsOthers(t, ctx.now())) return null; // ใส่วันเกิดทีหลัง < 18 / ปิดตั้งค่า = การ์ดเก่าที่คนอื่นส่งใช้ไม่ได้
    if (await isBlockedBetween(ctx.db, ref.author, t.id)) return null;
  }
  return t;
}

/** ข้อมูลการ์ด (ดึงสด) · ไม่พบ/ระงับ/บล็อก/ไม่ยอมแล้ว = gone เหมือนกันหมด ไม่บอกเหตุผล */
export async function contactCard(ctx: Ctx, room: string, msgId: string): Promise<ContactCard> {
  const uid = await requireActive(ctx);
  const t = await visibleCard(ctx, uid, room, msgId);
  if (!t) return { state: "gone" };
  let relation: ContactRelation = "can_request";
  if (t.id === uid) relation = "self";
  else if (await areFriends(ctx.db, uid, t.id)) relation = "friends";
  else if (await first(ctx.db, "SELECT 1 AS x FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", uid, t.id)) relation = "pending_out";
  else if (await first(ctx.db, "SELECT 1 AS x FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", t.id, uid)) relation = "pending_in";
  return { state: "ok", user: { id: t.id, username: t.username, display_name: t.display_name, avatar_url: t.avatar_url }, relation };
}

/** "เพิ่มเพื่อน" จากการ์ด = ทางขอเป็นเพื่อนเดิมทุกกติกา (การ์ดไม่ใช่ลิงก์เชิญ) */
export async function addFromContact(ctx: Ctx, room: string, msgId: string) {
  const uid = await requireActive(ctx);
  const t = await visibleCard(ctx, uid, room, msgId);
  if (!t) throw notFound("contact_not_found");
  return sendFriendRequest(ctx, { user_id: t.id });
}

/** ส่งต่อการ์ด (services/forward): ตรวจกติกาซ้ำในนามผู้ส่งต่อ */
export async function assertForwardContact(ctx: Ctx, uid: string, contactId: string) {
  if (!(await mayShareContact(ctx, uid, contactId))) throw forbidden("contact_not_shareable");
}

