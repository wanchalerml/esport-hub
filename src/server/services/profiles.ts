import { defaultLocale, fromAcceptLanguage, fromZone, isLocale, type Locale } from "@/i18n/dict";
import { accountStatus, ageGroupOf, ageOn, assertBirthDateKnown, minAge, requireUser, type AccountStatus } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { invalid, notFound } from "../errors";
import { consentRequired, startConsent } from "./consent";
import { isSuperAdmin } from "../safety/traffic";
import { LEGAL_VERSION } from "@/legal/docs";
import { avatarSql } from "./avatar-url";

export interface MyProfile {
  id: string;
  username: string | null;
  display_name: string | null;
  /** #avatar-same-everywhere: รูปที่แสดงจริง (avatarSql เดียวกับทุกจอ · เลือกตัวอักษร = null) */
  avatar_url: string | null;
  /** รูป Google ดิบจาก SSO (ใช้ภายในหน้าตั้งค่า/แถบชวนเท่านั้น) */
  google_avatar_url: string | null;
  country_zone: string | null;
  birth_date: string | null;
  age_group: string;
  allow_stranger_dm: boolean;
  parental_consent: string;
  onboarded_at: number | null;
  suspended_at: number | null;
  account_status: AccountStatus;
  is_app_admin: boolean;
  /** ภาษาที่เลือก (#esport-i18n) · null = ยังไม่เลือก */
  locale: string | null;
}

/** ข้อมูลที่คนอื่นเห็นได้ — ห้ามเพิ่ม birth_date / age_group / allow_stranger_dm */
export const PUBLIC_PROFILE_COLUMNS = "id, username, display_name, avatar_url, country_zone, created_at";
export interface PublicProfile {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  country_zone: string | null;
  created_at: number;
}

const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function ensureProfile(ctx: Ctx, userId: string, displayName: string | null, avatarUrl: string | null) {
  const now = ctx.now();
  await run(
    ctx.db,
    `INSERT INTO profiles (id, display_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    userId,
    displayName ? displayName.slice(0, 40) : null,
    avatarUrl,
    now,
    now,
  );
}

export async function getMyProfile(ctx: Ctx): Promise<MyProfile> {
  const uid = requireUser(ctx);
  const p = await first<Omit<MyProfile, "allow_stranger_dm" | "is_app_admin" | "account_status"> & { allow_stranger_dm: number; is_app_admin: number }>(
    ctx.db,
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url, p.avatar_url AS google_avatar_url, p.country_zone, p.birth_date, p.allow_stranger_dm,
            p.parental_consent, p.onboarded_at, p.suspended_at, coalesce(p.ui_locale, p.locale) AS locale,
            EXISTS (SELECT 1 FROM app_admins a WHERE a.user_id = p.id) AS is_app_admin
     FROM profiles p WHERE p.id = ?`,
    uid,
  );
  if (!p) throw notFound();
  return {
    ...p,
    age_group: ageGroupOf(p.birth_date, ctx.now()),
    allow_stranger_dm: p.allow_stranger_dm === 1,
    is_app_admin: p.is_app_admin === 1,
    account_status: await accountStatus(ctx.db, uid),
  };
}

export async function getPublicProfile(ctx: Ctx, id: string): Promise<PublicProfile> {
  requireUser(ctx);
  // บัญชีรอผู้ปกครองยินยอม / ถูกระงับ ไม่มีโปรไฟล์สาธารณะ
  const p = await first<PublicProfile>(
    ctx.db,
    // #avatar-same-everywhere: รูปผ่าน avatarSql ตัวเดียวกับทุกจอ (เดิมคืน avatar_url ดิบ = รูป Google แม้เลือกตัวอักษร)
    `SELECT p.id, p.username, p.display_name, ${avatarSql()} AS avatar_url, p.country_zone, p.created_at FROM profiles p
     WHERE p.id = ? AND p.onboarded_at IS NOT NULL AND p.parental_consent <> 'required' AND p.suspended_at IS NULL`,
    id,
  );
  if (!p) throw notFound();
  return p;
}

export async function listZones(ctx: Ctx) {
  return all<{ code: string; name_th: string; name_en: string }>(
    ctx.db,
    "SELECT code, name_th, name_en FROM country_zones ORDER BY sort",
  );
}

async function assertZone(ctx: Ctx, zone: string) {
  if (!(await first(ctx.db, "SELECT 1 AS x FROM country_zones WHERE code = ?", zone))) throw invalid("invalid_zone");
}

export interface OnboardingInput {
  birth_date?: string | null;
  country_zone: string;
  username: string;
  display_name?: string | null;
  /** ยอมรับร่างข้อกำหนด/นโยบาย/แนวปฏิบัติเวอร์ชันปัจจุบัน (บันทึกพร้อมเวอร์ชัน) */
  accept_legal?: boolean;
  /** BETA_MODE=1: โค้ดเชิญเบต้า (ใช้ครั้งแรกที่ onboard) */
  beta_code?: string | null;
}

/** วันเกิดตั้งได้ครั้งเดียว · อายุ < MIN_AGE สมัครไม่ได้ · teen ปิด DM คนแปลกหน้า */
export async function completeOnboarding(ctx: Ctx, input: OnboardingInput): Promise<MyProfile> {
  const uid = requireUser(ctx);
  const me = await getMyProfile(ctx);
  const now = ctx.now();
  // #arena-no-age-step-ก (Kelvin 8 ธ.ค.): ไม่ถามวันเกิดแล้ว — การเข้าใช้ = ยืนยันอายุ 13+ (ต่ำกว่า 20 ได้รับความยินยอมแล้ว)
  // ไม่มีวันเกิด = age_group "unknown" → ทุกจุดถือเป็นผู้เยาว์ (DM คนแปลกหน้าปิด · โทร 1:1 relay เท่านั้น) · ข้อมูลอายุเดิมเก็บไว้ไม่ลบ
  // API เก่าที่ยังส่ง birth_date มา ตรวจเหมือนเดิม
  let birth = me.birth_date;
  if (!birth && input.birth_date) {
    const b = input.birth_date;
    if (!DATE_RE.test(b) || Number.isNaN(Date.parse(b + "T00:00:00Z"))) throw invalid("birth_date_required");
    if (Date.parse(b + "T00:00:00Z") > now) throw invalid("birth_date_in_future");
    if (ageOn(b, now) < minAge(ctx)) throw invalid("under_minimum_age");
    birth = b;
  }
  const username = input.username.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw invalid("invalid_username");
  await assertZone(ctx, input.country_zone);
  const taken = await first(ctx.db, "SELECT 1 AS x FROM profiles WHERE username = ? AND id <> ?", username, uid);
  if (taken) throw invalid("username_taken");
  // เบต้าปิด: สมัครใหม่ต้องมีโค้ดเชิญเบต้า + เฉพาะโซนไทย (ตรวจครบทุกอย่างก่อน แล้วค่อยใช้โค้ด)
  if (await needsBetaCode(ctx, me)) {
    if (input.country_zone !== "th") throw invalid("beta_th_only");
    await consumeBetaCode(ctx, String(input.beta_code ?? "").trim(), uid);
  }

  const ageGroup = ageGroupOf(birth, now);
  // สถานะยินยอมไม่ลดลงเอง (ย้ายออกจากโซนไทยไม่ทำให้พ้นการยืนยัน)
  const needConsent = me.parental_consent === "not_required" && consentRequired(ctx, input.country_zone, birth, now);
  const consent = me.parental_consent;
  const display = input.display_name?.trim() ? input.display_name.trim().slice(0, 40) : me.display_name;

  await run(
    ctx.db,
    `UPDATE profiles SET birth_date = ?, age_group = ?, country_zone = ?, username = ?, display_name = ?,
       allow_stranger_dm = CASE WHEN ? = 'adult' THEN allow_stranger_dm ELSE 0 END,
       parental_consent = ?, onboarded_at = coalesce(onboarded_at, ?), updated_at = ?
     WHERE id = ?`,
    birth,
    ageGroup,
    input.country_zone,
    username,
    display,
    ageGroup,
    consent,
    now,
    now,
    uid,
  );
  if (needConsent) await startConsent(ctx, uid);
  await acceptLegal(ctx, uid);
  return getMyProfile(ctx);
}

/**
 * #arena-age-jit-ก (Kelvin 8 ธ.ค. 22:4x): กรอกวันเกิดจากแผ่นเล็กในหน้า (ครั้งแรกที่จะใช้ฟีเจอร์ที่ต้องรู้อายุ) · ตั้งได้ครั้งเดียว
 * กรอกแล้วใช้กฎตามอายุจริง: ต่ำกว่า MIN_AGE = ไม่รับ · โซนไทย < 20 = ต้องผู้ปกครองยินยอม (สถานะรอยินยอมตามเดิม) · 18+ = ผู้ใหญ่
 */
export async function setBirthDate(ctx: Ctx, birthDate: string): Promise<MyProfile> {
  const uid = requireUser(ctx);
  const me = await getMyProfile(ctx);
  if (me.birth_date) throw invalid("birth_date_already_set");
  const b = String(birthDate ?? "");
  const now = ctx.now();
  if (!DATE_RE.test(b) || Number.isNaN(Date.parse(b + "T00:00:00Z"))) throw invalid("birth_date_required");
  if (Date.parse(b + "T00:00:00Z") > now) throw invalid("birth_date_in_future");
  if (ageOn(b, now) < minAge(ctx)) throw invalid("under_minimum_age");
  const ageGroup = ageGroupOf(b, now);
  const needConsent = me.parental_consent === "not_required" && consentRequired(ctx, me.country_zone, b, now);
  await run(
    ctx.db,
    `UPDATE profiles SET birth_date = ?, age_group = ?,
       allow_stranger_dm = CASE WHEN ? = 'adult' THEN allow_stranger_dm ELSE 0 END, updated_at = ?
     WHERE id = ? AND birth_date IS NULL`,
    b,
    ageGroup,
    ageGroup,
    now,
    uid,
  );
  if (needConsent) await startConsent(ctx, uid);
  return getMyProfile(ctx);
}

export interface ProfilePatch {
  display_name?: string;
  avatar_url?: string | null;
  country_zone?: string;
  allow_stranger_dm?: boolean;
}

/** แก้ได้เฉพาะของตัวเอง · birth_date/age_group แก้ไม่ได้ · teen เปิด DM คนแปลกหน้าไม่ได้ */
export async function updateMyProfile(ctx: Ctx, patch: ProfilePatch): Promise<MyProfile> {
  const uid = requireUser(ctx);
  const me = await getMyProfile(ctx);
  if (patch.country_zone !== undefined) await assertZone(ctx, patch.country_zone);
  if (patch.display_name !== undefined && (patch.display_name.trim().length < 1 || patch.display_name.length > 40)) {
    throw invalid("invalid_display_name");
  }
  const allow = patch.allow_stranger_dm === undefined ? me.allow_stranger_dm : patch.allow_stranger_dm;
  // #arena-age-jit-ก: เปิดรับ DM คนแปลกหน้าโดยยังไม่มีวันเกิด → ถามวันเกิดก่อน
  if (patch.allow_stranger_dm === true && !me.birth_date) await assertBirthDateKnown(ctx.db, uid);
  await run(
    ctx.db,
    `UPDATE profiles SET display_name = ?, avatar_url = ?, country_zone = ?, allow_stranger_dm = ?, updated_at = ?
     WHERE id = ?`,
    patch.display_name?.trim() ?? me.display_name,
    patch.avatar_url === undefined ? me.google_avatar_url : patch.avatar_url,
    patch.country_zone ?? me.country_zone,
    allow && me.age_group === "adult" ? 1 : 0,
    ctx.now(),
    uid,
  );
  // ย้ายเข้าโซนไทยตอนอายุ < 20 → ต้องให้ผู้ปกครองยินยอมเหมือนสมัครใหม่
  if (patch.country_zone && me.parental_consent === "not_required" && consentRequired(ctx, patch.country_zone, me.birth_date, ctx.now())) {
    await startConsent(ctx, uid);
  }
  return getMyProfile(ctx);
}

/** บันทึกการยอมรับร่างกฎหมายต่อเวอร์ชัน (terms/privacy/guidelines) */
export async function acceptLegal(ctx: Ctx, uid: string) {
  await ctx.db.batch(
    (["terms", "privacy", "guidelines"] as const).map((doc) =>
      ctx.db
        .prepare("INSERT INTO legal_acceptances (user_id, doc, version, accepted_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(uid, doc, LEGAL_VERSION, ctx.now()),
    ),
  );
}

/** ใช้โค้ดเบต้า 1 ครั้ง (UPDATE แบบมีเงื่อนไข กันใช้เกิน) */
async function consumeBetaCode(ctx: Ctx, code: string, uid: string) {
  if (!/^[A-Za-z0-9-]{4,40}$/.test(code)) throw invalid("beta_code_required");
  const r = await first<{ code: string }>(
    ctx.db,
    "UPDATE beta_codes SET uses = uses + 1 WHERE code = ? AND uses < max_uses AND (expires_at IS NULL OR expires_at > ?) RETURNING code",
    code,
    ctx.now(),
  );
  if (!r) throw invalid("beta_code_invalid");
  await run(ctx.db, "UPDATE profiles SET beta_code = ? WHERE id = ?", code, uid);
}

/** ตั้งภาษาในโปรไฟล์ (ตัวเลือกใน /settings, header, login/onboarding) */
export async function setMyLocale(ctx: Ctx, locale: string): Promise<Locale> {
  const uid = requireUser(ctx);
  if (!isLocale(locale)) throw invalid("invalid_locale");
  // ui_locale = ทุกภาษา · locale เดิม (CHECK 5 ภาษา · 0008) เขียนเฉพาะภาษาที่อยู่ในรายการเดิม
  await run(
    ctx.db,
    "UPDATE profiles SET ui_locale = ?, locale = CASE WHEN ? IN ('th', 'en', 'zh-Hans', 'ko', 'lo') THEN ? ELSE NULL END, updated_at = ? WHERE id = ?",
    locale,
    locale,
    locale,
    ctx.now(),
    uid,
  );
  return locale;
}

/** หลัง onboarding: ยังไม่เคยเลือกภาษา → บันทึกจาก cookie/Accept-Language ก่อน แล้วค่อยโซน */
export async function ensureLocale(ctx: Ctx, hint: { cookie?: string | null; acceptLanguage?: string | null }): Promise<Locale> {
  const me = await getMyProfile(ctx);
  if (isLocale(me.locale)) return me.locale;
  const l = (isLocale(hint.cookie) ? hint.cookie : null) ?? fromAcceptLanguage(hint.acceptLanguage) ?? fromZone(me.country_zone) ?? defaultLocale;
  return setMyLocale(ctx, l);
}

/**
 * ต้องกรอกโค้ดเชิญเบต้าไหม (ใช้ทั้งหน้า onboarding และตอนบันทึก ให้ตรงกัน · #esport-prod-fix1)
 * BETA_MODE=1 + ยังไม่เคย onboard → ต้องมีโค้ด · ยกเว้น super admin (SUPER_ADMIN_EMAILS) ไม่งั้นคนแรกบน production สร้างโค้ดเชิญไม่ได้
 */
export async function needsBetaCode(ctx: Ctx, me?: Pick<MyProfile, "onboarded_at">): Promise<boolean> {
  if (ctx.env.BETA_MODE !== "1") return false;
  const profile = me ?? (await getMyProfile(ctx));
  if (profile.onboarded_at) return false;
  return !(await isSuperAdmin(ctx));
}
