/**
 * มิเตอร์ข้อมูลขาออกของการโทร (#esport-p2 ข้อ 6–7)
 * - แหล่ง 1: client วัดจริงจาก getStats (ไบต์ที่รับจาก SFU / ผ่าน TURN) รายงานทาง WebSocket → DO รวบเขียน D1
 * - แหล่ง 2: Cloudflare GraphQL Analytics (ยอดเรียกเก็บจริง) ถ้าตั้ง CF_ANALYTICS_TOKEN — ดึงรายชั่วโมง (cron)
 * - ยอดที่ใช้ตัดสิน = ค่ามากกว่าของสองแหล่ง (กันประเมินต่ำ)
 * - ≥ 80% ของเพดานรายวัน → แจ้งแอดมิน (ครั้งเดียว/วัน) · ≥ 100% → ปิดวิดีโอกลุ่มใหม่ถึงรอบวันถัดไป (UTC) เสียงยังใช้ได้
 */
import { VID } from "@/realtime/protocol";
import { sendEmail } from "../auth/email";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { utcDay } from "../usage";
import { ALERT_PCT, GB, MONTHLY_CAP_GB, dailyCapBytes } from "./config";

export type MediaSource = "sfu_est" | "turn_est" | "p2p" | "sfu_cf" | "turn_cf";

/** บวกยอดที่ client รายงาน (เรียกจาก Durable Object ตอน flush) */
export async function addMediaBytes(db: D1Database, day: string, source: "sfu_est" | "turn_est" | "p2p", bytes: number) {
  if (!(bytes > 0)) return;
  await db
    .prepare(
      `INSERT INTO media_usage_daily (day, source, bytes) VALUES (?, ?, ?)
       ON CONFLICT (day, source) DO UPDATE SET bytes = bytes + excluded.bytes`,
    )
    .bind(day, source, Math.round(bytes))
    .run();
}

async function setCfBytes(db: D1Database, day: string, source: "sfu_cf" | "turn_cf", bytes: number) {
  await db
    .prepare(
      `INSERT INTO media_usage_daily (day, source, bytes) VALUES (?, ?, ?)
       ON CONFLICT (day, source) DO UPDATE SET bytes = excluded.bytes`,
    )
    .bind(day, source, Math.round(bytes))
    .run();
}

export interface MediaDay {
  day: string;
  sfu: number;
  turn: number;
  p2p: number;
  /** ยอดเตือน = max(วัดเอง, Cloudflare) ของ SFU + TURN */
  billable: number;
  /** ยอดจาก client (จำกัดเพดานต่อ session แล้ว) */
  estimated: number;
  /** ยอดจาก Cloudflare Analytics (null = ยังไม่มีข้อมูล) */
  cloudflare: number | null;
}

function summarize(day: string, rows: { source: string; bytes: number }[]): MediaDay {
  const has = (s: string) => rows.some((r) => r.source === s);
  const get = (s: string) => rows.find((r) => r.source === s)?.bytes ?? 0;
  const estimated = get("sfu_est") + get("turn_est");
  const cloudflare = has("sfu_cf") || has("turn_cf") ? get("sfu_cf") + get("turn_cf") : null;
  const sfu = Math.max(get("sfu_est"), get("sfu_cf"));
  const turn = Math.max(get("turn_est"), get("turn_cf"));
  return { day, sfu, turn, p2p: get("p2p"), billable: sfu + turn, estimated, cloudflare };
}

/**
 * ยอดที่ใช้ตัดวิดีโอ (#esport-p3 ข้อ 0): มี CF_ANALYTICS_TOKEN → ใช้ยอด Cloudflare เป็นหลัก (client เป็นแค่ตัวเตือน)
 * ไม่มี token → ใช้ยอดจาก client ที่ถูกจำกัดเพดานต่อ session แล้ว
 */
export function enforcementBytes(env: Pick<Env, "CF_ANALYTICS_TOKEN" | "CF_ACCOUNT_ID">, d: MediaDay): number {
  return env.CF_ANALYTICS_TOKEN && env.CF_ACCOUNT_ID ? (d.cloudflare ?? 0) : d.estimated;
}

export async function mediaUsage(env: Env, now = Date.now()): Promise<MediaDay> {
  const day = utcDay(now);
  const rows = (await env.DB.prepare("SELECT source, bytes FROM media_usage_daily WHERE day = ?").bind(day).all<{ source: string; bytes: number }>()).results;
  return summarize(day, rows);
}

export async function mediaMonth(env: Env, now = Date.now()) {
  const month = utcDay(now).slice(0, 7);
  const rows = (
    await env.DB.prepare("SELECT day, source, bytes FROM media_usage_daily WHERE day LIKE ? ORDER BY day DESC").bind(`${month}-%`).all<{ day: string; source: string; bytes: number }>()
  ).results;
  const days = [...new Set(rows.map((r) => r.day))].map((d) => summarize(d, rows.filter((r) => r.day === d)));
  return { month, days, billable: days.reduce((n, d) => n + d.billable, 0), capBytes: MONTHLY_CAP_GB * GB };
}

/** #esport-screenshare: แชร์จอกินข้อมูลมากสุด → ปิดก่อนวิดีโอ เมื่อใช้ถึง 90% ของเพดานวัน */
export async function isScreenCapped(env: Env, now = Date.now()): Promise<boolean> {
  return enforcementBytes(env, await mediaUsage(env, now)) >= dailyCapBytes(env) * 0.9;
}

/** #chat-video-p2p: ใช้ถึง VID.TURN_PCT ของเพดานวัน → ไม่ให้ TURN กับการส่งวิดีโอ (ต่อตรงยังได้ · สายโทรไม่เกี่ยว) */
export async function isVidTurnCapped(env: Env, now = Date.now()): Promise<boolean> {
  return enforcementBytes(env, await mediaUsage(env, now)) >= (dailyCapBytes(env) * VID.TURN_PCT) / 100;
}

/** ถึงเพดานวันนี้แล้ว → ห้ามเปิดวิดีโอกลุ่มใหม่ */
export async function isVideoCapped(env: Env, now = Date.now()): Promise<boolean> {
  return enforcementBytes(env, await mediaUsage(env, now)) >= dailyCapBytes(env);
}

/** ดึงยอดจริงจาก Cloudflare (ถ้ามี token) — ชื่อ dataset ตาม GraphQL Analytics ของ Realtime (ยังไม่ได้ทดสอบกับบัญชีจริง) */
export async function refreshCloudflareMedia(env: Env, now = Date.now()): Promise<{ ok: boolean; error?: string }> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return { ok: false, error: "not_configured" };
  const day = utcDay(now);
  const query = `query ($acc: String!, $day: Date!) { viewer { accounts(filter: { accountTag: $acc }) {
    callsUsageAdaptiveGroups(limit: 100, filter: { date_geq: $day, date_leq: $day }) { sum { egressBytes } }
    callsTurnUsageAdaptiveGroups(limit: 100, filter: { date_geq: $day, date_leq: $day }) { sum { egressBytes } }
  } } }`;
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { acc: env.CF_ACCOUNT_ID, day } }),
    });
    const body = (await res.json()) as {
      data?: { viewer: { accounts: { callsUsageAdaptiveGroups: { sum: { egressBytes: number } }[]; callsTurnUsageAdaptiveGroups: { sum: { egressBytes: number } }[] }[] } };
      errors?: { message: string }[];
    };
    const acc = body.data?.viewer.accounts[0];
    if (!res.ok || !acc) return { ok: false, error: body.errors?.[0]?.message ?? `http_${res.status}` };
    await setCfBytes(env.DB, day, "sfu_cf", acc.callsUsageAdaptiveGroups.reduce((n, g) => n + g.sum.egressBytes, 0));
    await setCfBytes(env.DB, day, "turn_cf", acc.callsTurnUsageAdaptiveGroups.reduce((n, g) => n + g.sum.egressBytes, 0));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "fetch_failed" };
  }
}

/** ตรวจเพดาน → บันทึก/แจ้งเตือนแอดมินครั้งเดียวต่อวันต่อระดับ (อีเมลถ้าตั้ง Resend แล้ว) */
export async function checkMediaAlerts(ctx: Ctx): Promise<{ pct: number; raised: number[] }> {
  const use = await mediaUsage(ctx.env, ctx.now());
  const cap = dailyCapBytes(ctx.env);
  const pct = Math.round((use.billable / cap) * 1000) / 10;
  const raised: number[] = [];
  for (const level of [ALERT_PCT, 100]) {
    if (pct < level) continue;
    const r = await ctx.db
      .prepare("INSERT INTO media_alerts (day, level, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING level")
      .bind(use.day, level, use.billable, ctx.now())
      .first<{ level: number }>();
    if (!r) continue;
    raised.push(level);
    const admins = (
      await ctx.db.prepare("SELECT u.email FROM app_admins a JOIN users u ON u.id = a.user_id WHERE u.email IS NOT NULL ORDER BY a.created_at LIMIT 3").all<{ email: string }>()
    ).results;
    const gb = (use.billable / GB).toFixed(1);
    const text =
      level >= 100
        ? `ข้อมูลโทรวันนี้ ${gb} GB ถึงเพดาน ${cap / GB} GB แล้ว — ปิดวิดีโอกลุ่มใหม่ชั่วคราวถึงรอบวันถัดไป (เสียงยังใช้ได้)`
        : `ข้อมูลโทรวันนี้ ${gb} GB เกิน ${level}% ของเพดาน ${cap / GB} GB`;
    for (const a of admins) {
      await sendEmail(ctx, a.email, `AaiixZ Chat: เตือนข้อมูลโทร ${level}%`, text).catch(() => {});
    }
  }
  return { pct, raised };
}

export async function mediaAlerts(env: Env, now = Date.now()) {
  return (await env.DB.prepare("SELECT day, level, bytes, created_at FROM media_alerts WHERE day = ? ORDER BY level").bind(utcDay(now)).all<{ day: string; level: number; bytes: number; created_at: number }>()).results;
}
