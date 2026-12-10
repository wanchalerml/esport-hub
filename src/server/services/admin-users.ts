/**
 * #admin-user-list (superapp-76 · Kelvin 23:51 10 ธ.ค. 2569): รายการบัญชีผู้ใช้ในหน้าแอดมิน — อ่าน D1 อย่างเดียว
 * - app_admins เท่านั้น · ใหม่สุดก่อน · หน้าละ 50 · ค้นชื่อ/@ · กรองช่วงวัน (วันที่ไทย)
 * - ไม่คืน birth_date / อีเมลเต็ม: อีเมลปิดบางส่วน (a***@gmail.com) · อายุเป็นแค่ป้าย teen/unknown
 * - วิธีเข้า: มีบัญชี Google = "google" (SSO Super Apps ส่ง sub ของ Google เดียวกัน แยกไม่ได้จากข้อมูลเดิม) · ไม่มี = "email"
 * - #admin-user-list-plus: มาจากไหน (users.signup_source · NULL = บัญชีเก่า "unknown") + กราฟสมัครรายวัน 30 วัน + ยอดต่อช่องทาง 7/30 วัน
 */
export type SourceKey = SignupSource | "unknown";
export const SOURCE_KEYS: SourceKey[] = [...SIGNUP_SOURCES, "unknown"];
const isSourceKey = (s: string | null | undefined): s is SourceKey => !!s && (SOURCE_KEYS as string[]).includes(s);
import { ageGroupOf, requireAppAdmin, type AgeGroup } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { avatarSql } from "./avatar-url";
import { SIGNUP_SOURCES, type SignupSource } from "../auth/signup-source";

export const ADMIN_USERS_PAGE = 50;
const DAY = 24 * 3600_000;
const TH_OFFSET = 7 * 3600_000;

/** เวลาเริ่มวัน (เวลาไทย) ของ ts */
export const thDayStart = (ts: number) => Math.floor((ts + TH_OFFSET) / DAY) * DAY - TH_OFFSET;
/** "YYYY-MM-DD" (วันที่ไทย) → ms เริ่มวัน · ไม่ถูกต้อง = null */
export function thDate(s: string | null | undefined): number | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : t - TH_OFFSET;
}

export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

export interface AdminUserRow {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  created_at: number;
  last_active: number | null;
  method: "google" | "email";
  ui_locale: string | null;
  age: AgeGroup;
  email: string | null;
  source: SourceKey;
  inviter: string | null;
  ref: string | null;
}

export interface AdminUserList {
  stats: { total: number; today: number; week: number; activeToday: number };
  rows: AdminUserRow[];
  /** 30 วันล่าสุด (เวลาไทย) เก่า → ใหม่ · นับตามช่องทาง */
  daily: { day: string; counts: Partial<Record<SourceKey, number>>; total: number }[];
  bySource: Record<SourceKey, { d7: number; d30: number }>;
  page: number;
  pages: number;
  matched: number;
}

export async function listUsers(
  ctx: Ctx,
  opts: { q?: string | null; from?: string | null; to?: string | null; page?: number; source?: string | null; ip?: string | null } = {},
): Promise<AdminUserList> {
  await requireAppAdmin(ctx);
  const now = ctx.now();
  const today = thDayStart(now);
  const lastActive = "max(coalesce(p.last_seen_at, 0), coalesce((SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id), 0))";
  const stats = await first<{ total: number; today: number; week: number; active: number }>(
    ctx.db,
    `SELECT count(*) AS total,
            sum(u.created_at >= ?1) AS today,
            sum(u.created_at >= ?2) AS week,
            sum(${lastActive} >= ?1) AS active
       FROM users u LEFT JOIN profiles p ON p.id = u.id`,
    today,
    today - 6 * DAY,
  );

  const where: string[] = [];
  const params: unknown[] = [];
  const q = (opts.q ?? "").trim().replace(/^@/, "").slice(0, 40);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(p.display_name LIKE ? ESCAPE '\\' OR p.username LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  const from = thDate(opts.from);
  const to = thDate(opts.to);
  if (from !== null) {
    where.push("u.created_at >= ?");
    params.push(from);
  }
  if (to !== null) {
    where.push("u.created_at < ?");
    params.push(to + DAY);
  }
  if (isSourceKey(opts.source)) {
    if (opts.source === "unknown") where.push("u.signup_source IS NULL");
    else {
      where.push("u.signup_source = ?");
      params.push(opts.source);
    }
  }
  if (opts.ip && /^[A-Za-z0-9_-]{8}$/.test(opts.ip)) {
    where.push("u.signup_ip8 = ?");
    params.push(opts.ip);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const matched = (await first<{ n: number }>(ctx.db, `SELECT count(*) AS n FROM users u LEFT JOIN profiles p ON p.id = u.id ${w}`, ...params))?.n ?? 0;
  const pages = Math.max(1, Math.ceil(matched / ADMIN_USERS_PAGE));
  const page = Math.min(Math.max(1, Math.floor(opts.page ?? 1) || 1), pages);
  const raw = await all<Omit<AdminUserRow, "method" | "age" | "email" | "last_active"> & { google: number; birth_date: string | null; email: string | null; last_active: number; signup_source: SignupSource | null; signup_ref: string | null; inviter: string | null }>(
    ctx.db,
    `SELECT u.id, p.display_name, p.username, ${avatarSql()} AS avatar_url, u.created_at, ${lastActive} AS last_active,
            EXISTS (SELECT 1 FROM auth_accounts a WHERE a.user_id = u.id AND a.provider = 'google') AS google,
            p.ui_locale, p.birth_date, u.email, u.signup_source, u.signup_ref,
            coalesce(ip.display_name, ip.username) AS inviter
       FROM users u LEFT JOIN profiles p ON p.id = u.id LEFT JOIN profiles ip ON ip.id = u.signup_inviter
       ${w}
      ORDER BY u.created_at DESC, u.id
      LIMIT ? OFFSET ?`,
    ...params,
    ADMIN_USERS_PAGE,
    (page - 1) * ADMIN_USERS_PAGE,
  );
  const rows = raw.map((r) => ({
    id: r.id,
    display_name: r.display_name,
    username: r.username,
    avatar_url: r.avatar_url,
    created_at: r.created_at,
    last_active: r.last_active || null,
    method: r.google ? ("google" as const) : ("email" as const),
    ui_locale: r.ui_locale,
    age: ageGroupOf(r.birth_date, now),
    email: maskEmail(r.email),
    source: r.signup_source ?? ("unknown" as const),
    inviter: r.inviter,
    ref: r.signup_ref,
  }));
  // กราฟ + ยอดต่อช่องทาง: อ่านครั้งเดียว GROUP BY วันไทย × ช่องทาง
  const start = today - 29 * DAY;
  const grouped = await all<{ d: number; s: SourceKey; n: number }>(
    ctx.db,
    "SELECT CAST((created_at + ?1) / ?2 AS INTEGER) AS d, coalesce(signup_source, 'unknown') AS s, count(*) AS n FROM users WHERE created_at >= ?3 GROUP BY d, s",
    TH_OFFSET,
    DAY,
    start,
  );
  const firstDay = Math.floor((start + TH_OFFSET) / DAY);
  const daily = Array.from({ length: 30 }, (_, i) => ({ day: new Date((firstDay + i) * DAY).toISOString().slice(0, 10), counts: {} as Partial<Record<SourceKey, number>>, total: 0 }));
  const bySource = Object.fromEntries(SOURCE_KEYS.map((k) => [k, { d7: 0, d30: 0 }])) as Record<SourceKey, { d7: number; d30: number }>;
  for (const g of grouped) {
    const i = g.d - firstDay;
    const k = isSourceKey(g.s) ? g.s : "unknown";
    if (i < 0 || i >= 30) continue;
    daily[i].counts[k] = (daily[i].counts[k] ?? 0) + g.n;
    daily[i].total += g.n;
    bySource[k].d30 += g.n;
    if (i >= 23) bySource[k].d7 += g.n;
  }
  return {
    stats: { total: stats?.total ?? 0, today: stats?.today ?? 0, week: stats?.week ?? 0, activeToday: stats?.active ?? 0 },
    rows,
    daily,
    bySource,
    page,
    pages,
    matched,
  };
}
