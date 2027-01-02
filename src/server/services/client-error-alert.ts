/**
 * #error-alert (Kelvin 13:26): error รหัสเดียวกัน > 5 ครั้งใน 10 นาที →
 *   - GitHub issue ป้าย `client-error-alert` (1 issue/รหัส/วัน · เกิดซ้ำวันเดียวกัน = คอมเมนต์ยอด ไม่ถี่กว่าชั่วโมงละครั้ง)
 *   - web push แอดมินทุกคน (ครั้งแรกของวัน + ทุกครั้งที่คอมเมนต์)
 * repo เป็นสาธารณะ → issue มีแค่ รหัส/กลุ่ม/ยอด/เบราว์เซอร์/OS/ชนิดไฟล์/เวอร์ชัน/หน้า (ข้อมูลเดียวกับ client_errors ไม่มีตัวตน/เนื้อหา)
 * ไม่มี GITHUB_ALERT_TOKEN = ส่งแค่ push · เปิด issue ใหม่ได้ไม่เกิน 10 รหัส/วัน (กันคนส่งรหัสมั่วมาเปิด issue รัว ๆ)
 */
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { all, first, run } from "../db";
import { utcDay } from "../usage";
import { deliver } from "./push";

export const ALERT_THRESHOLD = 5; // > 5 ครั้ง
export const ALERT_WINDOW_MS = 10 * 60_000;
export const ALERT_REPEAT_MS = 3600_000;
export const ALERT_MAX_ISSUES_PER_DAY = 10;
export const ALERT_LABEL = "client-error-alert";
const DAY = 24 * 3600_000;

type Fetch = typeof fetch;
interface Summary {
  total: number;
  users: number;
  window: number;
  browsers: string;
  oses: string;
  mimes: string;
  versions: string;
  pages: string;
}

async function summary(db: D1Database, day: string, area: string, code: string, since: number): Promise<Summary> {
  const top = async (col: string) =>
    (await all<{ v: string; n: number }>(db, `SELECT ${col} AS v, count(*) AS n FROM client_errors WHERE day = ? AND area = ? AND code = ? AND ${col} IS NOT NULL GROUP BY ${col} ORDER BY n DESC LIMIT 3`, day, area, code))
      .map((r) => `${r.v} (${r.n})`)
      .join(", ") || "—";
  const t = await first<{ total: number; users: number }>(db, "SELECT count(*) AS total, count(DISTINCT user_hash) AS users FROM client_errors WHERE day = ? AND area = ? AND code = ?", day, area, code);
  const w = await first<{ n: number }>(db, "SELECT count(*) AS n FROM client_errors WHERE area = ? AND code = ? AND at > ?", area, code, since);
  return { total: t?.total ?? 0, users: t?.users ?? 0, window: w?.n ?? 0, browsers: await top("browser"), oses: await top("os"), mimes: await top("mime"), versions: await top("app_version"), pages: await top("page") };
}

function issueBody(day: string, area: string, code: string, s: Summary, threshold = ALERT_THRESHOLD): string {
  return [
    threshold === 0 ? `เหตุที่ต้องดูทันที (#error-alert · ${area})` : `รหัส error จากเครื่องผู้ใช้เกิน ${threshold} ครั้งใน 10 นาที (#error-alert)`,
    "",
    `| | |`,
    `| --- | --- |`,
    `| วัน (UTC) | ${day} |`,
    `| กลุ่ม | \`${area}\` |`,
    `| รหัส | \`${code}\` |`,
    `| 10 นาทีล่าสุด | ${s.window} ครั้ง |`,
    `| ทั้งวัน | ${s.total} ครั้ง · ${s.users} คน |`,
    `| เบราว์เซอร์ | ${s.browsers} |`,
    `| OS | ${s.oses} |`,
    `| ชนิดไฟล์ | ${s.mimes} |`,
    `| เวอร์ชันแอป | ${s.versions} |`,
    `| หน้า | ${s.pages} |`,
    "",
    "ไม่มีข้อมูลระบุตัว/เนื้อหา (ตาราง client_errors) · ดูยอดรายวันที่หน้าแอดมิน /chat/admin",
  ].join("\n");
}

export async function gh(env: Env, f: Fetch, path: string, body: unknown): Promise<{ number?: number } | null> {
  if (!env.GITHUB_ALERT_TOKEN) return null;
  const repo = env.GITHUB_ALERT_REPO || "wanchalerml/esport-hub";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return null;
  const r = await f(`https://api.github.com/repos/${repo}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_ALERT_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "aaiixz-arena-alert",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!r || !r.ok) {
    console.warn(`error-alert: github ${path} → ${r?.status ?? "network"}`);
    return null;
  }
  return (await r.json().catch(() => ({}))) as { number?: number };
}

async function pushAdmins(env: Env, f: Fetch, area: string, code: string, n: number) {
  const admins = (await all<{ user_id: string }>(env.DB, "SELECT user_id FROM app_admins")).map((r) => r.user_id);
  if (!admins.length) return;
  await deliver(env, { users: admins, title: "AaiixZ Chat error", ptype: "alert", body: `${area} · ${code} · ${n}× / 10 min`, url: "/admin", tag: `error-alert-${area}-${code}`.slice(0, 64) }, 5, f).catch(() => 0);
}

/**
 * เรียกหลังบันทึก client_errors 1 แถว · คืนสิ่งที่ทำ (ใช้ใน test)
 * กันซ้ำด้วย D1: แถว (วัน, กลุ่ม, รหัส) — INSERT สำเร็จเท่านั้นที่เปิด issue · คอมเมนต์ = UPDATE ที่ notified_at เก่ากว่า 1 ชม. สำเร็จเท่านั้น
 */
export async function maybeAlert(ctx: Ctx, area: string, code: string, f: Fetch = fetch, opts: { threshold?: number } = {}): Promise<"none" | "opened" | "commented"> {
  const now = ctx.now();
  const since = now - ALERT_WINDOW_MS;
  // #reviewer-login: threshold 0 = เตือนตั้งแต่ครั้งแรก (ล็อกอินผู้ตรวจผิด) · ค่าเริ่ม > 5 ครั้ง/10 นาที เหมือนเดิม
  const threshold = opts.threshold ?? ALERT_THRESHOLD;
  const w = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM client_errors WHERE area = ? AND code = ? AND at > ?", area, code, since);
  if ((w?.n ?? 0) <= threshold) return "none";
  const day = utcDay(now);
  const ins = await ctx.db.prepare("INSERT INTO client_error_alerts (day, area, code, created_at, notified_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(day, area, code, now, now).run();
  if (ins.meta.changes === 1) {
    const s = await summary(ctx.db, day, area, code, since);
    const opened = await first<{ n: number }>(ctx.db, "SELECT count(*) AS n FROM client_error_alerts WHERE day = ? AND issue_number IS NOT NULL", day);
    if ((opened?.n ?? 0) < ALERT_MAX_ISSUES_PER_DAY) {
      const issue = await gh(ctx.env, f, "/issues", { title: `[client-error] ${area} · ${code} (${day})`, body: issueBody(day, area, code, s, threshold), labels: [ALERT_LABEL] });
      if (issue?.number) await run(ctx.db, "UPDATE client_error_alerts SET issue_number = ? WHERE day = ? AND area = ? AND code = ?", issue.number, day, area, code);
    }
    await pushAdmins(ctx.env, f, area, code, s.window);
    return "opened";
  }
  const upd = await ctx.db.prepare("UPDATE client_error_alerts SET notified_at = ? WHERE day = ? AND area = ? AND code = ? AND notified_at <= ?").bind(now, day, area, code, now - ALERT_REPEAT_MS).run();
  if (upd.meta.changes !== 1) return "none";
  const s = await summary(ctx.db, day, area, code, since);
  const row = await first<{ issue_number: number | null }>(ctx.db, "SELECT issue_number FROM client_error_alerts WHERE day = ? AND area = ? AND code = ?", day, area, code);
  if (row?.issue_number) await gh(ctx.env, f, `/issues/${row.issue_number}/comments`, { body: `เกิดซ้ำ: 10 นาทีล่าสุด ${s.window} ครั้ง · ทั้งวัน ${s.total} ครั้ง · ${s.users} คน\nเบราว์เซอร์: ${s.browsers} · OS: ${s.oses} · ชนิดไฟล์: ${s.mimes} · เวอร์ชัน: ${s.versions}` });
  await pushAdmins(ctx.env, f, area, code, s.window);
  return "commented";
}

/** cron: ลบแถวแจ้งเตือนเกิน 30 วัน */
export async function cleanupAlerts(ctx: Ctx): Promise<void> {
  await run(ctx.db, "DELETE FROM client_error_alerts WHERE created_at < ?", ctx.now() - 30 * DAY);
}
