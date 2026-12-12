/**
 * #admin-reports (superapp-78 · Kelvin 00:09 11 ธ.ค. 2569): เรื่องแจ้งปัญหา (#report-problem) ในหน้าแอดมิน ข้างรายการบัญชี
 * - แต่ละเรื่อง: เวลา · ข้อความ · รูป (เสิร์ฟผ่าน Worker เฉพาะแอดมิน · no-store) · ผู้แจ้ง (ชื่อ/@ · เข้าใช้ครั้งแรก · มาจากไหน)
 * - สถานะ ใหม่/กำลังดู/แก้แล้ว (feedback.state) · แก้แล้ว = status 'done' (คิวเก่าในหน้า /admin หายไปด้วย)
 * - แอดมินระบบเท่านั้น · ไม่คืนอีเมล/วันเกิด/IP ของผู้แจ้ง
 */
import { requireAppAdmin } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { AppError, notFound } from "../errors";
import { avatarSql } from "./avatar-url";
import { followupsOf } from "./report-reply";
import { groupIdsOf, groupsOf, type GroupInfo } from "./report-dedupe";

export const REPORT_STATES = ["new", "reviewing", "fixed"] as const;
export type ReportState = (typeof REPORT_STATES)[number];
export const isReportState = (s: unknown): s is ReportState => typeof s === "string" && (REPORT_STATES as readonly string[]).includes(s);
export const ADMIN_REPORTS_PAGE = 30;

export interface AdminReportRow {
  id: string;
  created_at: number;
  message: string;
  page: string | null;
  app_version: string | null;
  browser: string | null;
  os: string | null;
  recent_errors: { area: string; code: string }[];
  images: number;
  state: ReportState;
  state_at: number | null;
  replied_at: number | null;
  /** #report-auto-close: ปิดจาก deploy ไหน (null = แอดมินปิด) */
  fixed_deploy: string | null;
  outcome: "confirmed" | "auto_closed" | "not_fixed" | null;
  reopened_at: number | null;
  followups: { id: string; note: string | null; created_at: number; images: number }[];
  /** #report-dedupe: กลุ่มเรื่องคล้ายกัน (แถวนี้ = หัวกลุ่ม) */
  group: GroupInfo;
  reporter: { id: string; display_name: string | null; username: string | null; avatar_url: string | null; first_seen: number | null; source: string } | null;
}

function parseErrors(j: string | null): { area: string; code: string }[] {
  try {
    const a = JSON.parse(j ?? "[]") as { area?: unknown; code?: unknown }[];
    return Array.isArray(a) ? a.filter((e) => typeof e?.area === "string" && typeof e?.code === "string").map((e) => ({ area: String(e.area), code: String(e.code) })) : [];
  } catch {
    return [];
  }
}

export async function listReports(ctx: Ctx, opts: { state?: string; page?: number } = {}) {
  await requireAppAdmin(ctx);
  const state = isReportState(opts.state) ? opts.state : null;
  const counts = Object.fromEntries(REPORT_STATES.map((s) => [s, 0])) as Record<ReportState, number>;
  for (const r of await all<{ state: ReportState; n: number }>(ctx.db, "SELECT state, count(*) AS n FROM feedback WHERE kind = 'bug' AND group_id IS NULL GROUP BY state")) counts[r.state] = r.n;
  const matched = state ? counts[state] : counts.new + counts.reviewing + counts.fixed;
  const pages = Math.max(1, Math.ceil(matched / ADMIN_REPORTS_PAGE));
  const page = Math.min(Math.max(1, Math.floor(opts.page ?? 1)), pages);
  const raw = await all<{
    id: string; created_at: number; message: string; page: string | null; app_version: string | null; browser: string | null; os: string | null; recent_errors: string | null;
    images: number; state: ReportState; state_at: number | null; replied_at: number | null; fixed_deploy: string | null; outcome: AdminReportRow["outcome"]; reopened_at: number | null; uid: string | null; display_name: string | null; username: string | null; avatar_url: string | null; first_seen: number | null; signup_source: string | null;
  }>(
    ctx.db,
    `SELECT f.id, f.created_at, f.message, f.page, f.app_version, f.browser, f.os, f.recent_errors, f.state, f.state_at, f.replied_at, f.fixed_deploy, f.outcome, f.reopened_at,
            (SELECT count(*) FROM feedback_images i WHERE i.feedback_id = f.id) AS images,
            u.id AS uid, p.display_name, p.username, ${avatarSql("p")} AS avatar_url, u.created_at AS first_seen, u.signup_source
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id LEFT JOIN profiles p ON p.id = f.user_id
      WHERE f.kind = 'bug' AND f.group_id IS NULL ${state ? "AND f.state = ?" : ""}
      ORDER BY CASE f.state WHEN 'new' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,
               (SELECT count(DISTINCT coalesce(m.user_id, m.id)) FROM feedback m WHERE m.id = f.id OR m.group_id = f.id) DESC,
               (SELECT max(max(m.created_at, coalesce(m.reopened_at, 0))) FROM feedback m WHERE m.id = f.id OR m.group_id = f.id) DESC
      LIMIT ? OFFSET ?`,
    ...(state ? [state] : []),
    ADMIN_REPORTS_PAGE,
    (page - 1) * ADMIN_REPORTS_PAGE,
  );
  const groups = await groupsOf(ctx, raw.map((r) => r.id));
  // อาการล่าสุดของสมาชิกกลุ่มแสดงที่หัวกลุ่มด้วย
  const memberOf = new Map<string, string>();
  for (const [h, g] of groups) for (const m of g.members) memberOf.set(m.id, h);
  const fuRaw = await followupsOf(ctx, [...raw.map((r) => r.id), ...memberOf.keys()]);
  const fu = new Map<string, { id: string; note: string | null; created_at: number; images: number }[]>();
  for (const [id, list] of fuRaw) {
    const h = memberOf.get(id) ?? id;
    fu.set(h, [...(fu.get(h) ?? []), ...list].sort((a, b) => b.created_at - a.created_at));
  }
  const rows: AdminReportRow[] = raw.map((r) => ({
    id: r.id,
    created_at: r.created_at,
    message: r.message,
    page: r.page,
    app_version: r.app_version,
    browser: r.browser,
    os: r.os,
    recent_errors: parseErrors(r.recent_errors),
    images: r.images,
    state: r.state,
    state_at: r.state_at,
    replied_at: r.replied_at,
    fixed_deploy: r.fixed_deploy,
    outcome: r.outcome,
    reopened_at: r.reopened_at,
    followups: fu.get(r.id) ?? [],
    group: groups.get(r.id) ?? { people: 1, size: 1, devQueue: false, members: [] },
    reporter: r.uid ? { id: r.uid, display_name: r.display_name, username: r.username, avatar_url: r.avatar_url, first_seen: r.first_seen, source: r.signup_source ?? "unknown" } : null,
  }));
  return { counts, rows, page, pages, state };
}

export async function setReportState(ctx: Ctx, id: string, state: unknown) {
  const admin = await requireAppAdmin(ctx);
  if (!isReportState(state)) throw new AppError("bad_state");
  const r = await first<{ id: string }>(ctx.db, "SELECT id FROM feedback WHERE id = ? AND kind = 'bug'", id);
  if (!r) throw notFound();
  // #report-dedupe: ทั้งกลุ่ม
  const ids = await groupIdsOf(ctx, id);
  await run(ctx.db, `UPDATE feedback SET state = ?, state_at = ?, state_by = ?, status = ? WHERE id IN (${ids.map(() => "?").join(",")})`, state, ctx.now(), admin, state === "fixed" ? "done" : "open", ...ids);
  return { ok: true, state };
}
