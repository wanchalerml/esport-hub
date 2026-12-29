/**
 * #call-health (Kelvin 15:52) — ต่อจาก test-call/result · ทำงานใน cron รายชั่วโมงตัวเดิม (หลัง 08:00 เวลาไทย)
 * 1) รายวัน: รุ่นเครื่องที่ทดสอบ ≥ 5 ครั้งใน 7 วันและดัง < 80% → GitHub issue ป้าย call-health (1 issue/รุ่น · อัปเดตตัวเลขใน issue เดิม)
 *    + push แอดมินตอนเปิด · กลับมาดัง ≥ 80% ใน 7 วัน = ปิด issue เอง
 * 2) รายสัปดาห์ (เช้าวันจันทร์): คอมเมนต์ 1 บรรทัดใน issue ป้าย android-health (#android-health)
 * ไม่มีข้อมูลส่วนตัวใน issue (ไม่มีชื่อ/อีเมล/user id) — มีแค่ตัวเลขรวมต่อรุ่นเครื่อง
 * งบ subrequest: ≤ CALL_HEALTH_BUDGET ต่อรอบ (GitHub + push) · cron หักจากงบข้อมูลเกม รวมยังไม่เกิน 40 · งานเหลือ = รอบชั่วโมงถัดไป
 * ไม่มี GITHUB_ALERT_TOKEN = ข้ามส่วน GitHub (ยัง push แอดมินได้)
 */
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { all, first, run } from "../db";
import { deliver } from "./push";
import { PERMS, type Perm } from "./test-call-results";
import { mbCleanupBefore, mbWeekRange, mbWeeklyLine, thaiMidnight } from "../calls/mb-stats";

export const CALL_HEALTH_LABEL = "call-health";
export const ANDROID_HEALTH_LABEL = "android-health";
export const HEALTH_MIN_TESTS = 5;
export const HEALTH_MIN_PCT = 80;
export const HEALTH_WINDOW_MS = 7 * 86_400_000;
/** ต้นช่วงสถิติสายทดสอบ: เที่ยงคืนไทย 6 วันก่อนวันนี้ (= 7 วันไทยรวมวันนี้) */
export const healthSince = (now: number) => thaiMidnight(now) - HEALTH_WINDOW_MS + 86_400_000;
/** เรียกภายนอกได้ไม่เกินเท่านี้ต่อรอบ cron (GitHub + push แอดมิน) */
export const CALL_HEALTH_BUDGET = 7;
/** เริ่มตรวจหลังเวลานี้ (ชั่วโมง เวลาไทย) */
export const HEALTH_HOUR_TH = 8;
const TH = 7 * 3600_000;

type Fetch = typeof fetch;
export interface ModelStat {
  model: string;
  tests: number;
  answered: number;
  rang: number;
  pct: number | null;
  androids: string;
  fails: Record<Perm, number>;
  avgLatencyMs: number | null;
}

/** วันที่/วันในสัปดาห์/สัปดาห์ ISO ตามเวลาไทย */
export function thClock(now: number) {
  const d = new Date(now + TH);
  const day = d.toISOString().slice(0, 10);
  const dow = d.getUTCDay(); // 1 = จันทร์
  const hour = d.getUTCHours();
  // สัปดาห์ ISO: วันพฤหัสของสัปดาห์นี้อยู่ปีไหน = ปีของสัปดาห์
  const thu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - ((dow + 6) % 7)));
  const y = thu.getUTCFullYear();
  const week = 1 + Math.floor((thu.getTime() - Date.UTC(y, 0, 1)) / 604_800_000);
  return { day, dow, hour, week: `${y}-W${String(week).padStart(2, "0")}` };
}

export async function modelStats(db: D1Database, now: number): Promise<ModelStat[]> {
  // #thai-midnight-stats: created_at = เที่ยงคืนไทย → 7 วันไทยรวมวันนี้ (วันนี้ + 6 วันก่อน) · เดิม now − 7×24 ชม.
  const since = healthSince(now);
  const rows = await all<{ model: string; n: number; ans: number; yes: number; lat: number | null } & Record<Perm, number>>(
    db,
    `SELECT model, count(*) AS n, coalesce(sum(rang IS NOT NULL), 0) AS ans, coalesce(sum(rang = 1), 0) AS yes, avg(latency_ms) AS lat,
       coalesce(sum(perm_notify = 0), 0) AS notify, coalesce(sum(perm_fullscreen = 0), 0) AS fullscreen,
       coalesce(sum(perm_battery = 0), 0) AS battery, coalesce(sum(perm_ringtone = 0), 0) AS ringtone
     FROM test_call_results WHERE created_at >= ? AND model IS NOT NULL GROUP BY model ORDER BY n DESC LIMIT 200`,
    since,
  );
  const vers = await all<{ model: string; android: string; n: number }>(
    db,
    `SELECT model, coalesce(android, '?') AS android, count(*) AS n FROM test_call_results WHERE created_at >= ? AND model IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC`,
    since,
  );
  return rows.map((r) => ({
    model: r.model,
    tests: r.n,
    answered: r.ans,
    rang: r.yes,
    pct: r.ans ? Math.round((r.yes / r.ans) * 100) : null,
    androids:
      vers
        .filter((v) => v.model === r.model)
        .slice(0, 4)
        .map((v) => `${v.android} (${v.n})`)
        .join(", ") || "—",
    fails: Object.fromEntries(PERMS.map((k) => [k, r[k]])) as Record<Perm, number>,
    avgLatencyMs: r.lat === null ? null : Math.round(r.lat),
  }));
}

/** รุ่นที่ต้องเปิด/คง issue: ทดสอบ ≥ 5 และดัง < 80% (ของคนที่ตอบ) */
export const isBad = (s: ModelStat) => s.tests >= HEALTH_MIN_TESTS && s.pct !== null && s.pct < HEALTH_MIN_PCT;
/** กลับมาปกติ: มีคนตอบใน 7 วัน และดัง ≥ 80% */
export const isHealthy = (s: ModelStat | undefined) => !!s && s.pct !== null && s.pct >= HEALTH_MIN_PCT;

const sec = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);
const failsText = (f: Record<Perm, number>) =>
  PERMS.filter((k) => f[k] > 0)
    .sort((a, b) => f[b] - f[a])
    .map((k) => `${k} ${f[k]}`)
    .join(" · ") || "—";
/** ชื่อรุ่นมาจากเครื่องผู้ใช้ (ตรวจรูปแบบตอนบันทึกแล้ว) — กันอักขระ markdown/@ อีกชั้น */
const safe = (s: string) => s.replace(/[^\p{L}\p{N} ._()+\-/,]/gu, "").slice(0, 80);

export function issueBody(s: ModelStat, day: string): string {
  return [
    `สายทดสอบของรุ่นนี้ดังน้อยกว่า ${HEALTH_MIN_PCT}% ใน 7 วัน (#call-health · อัปเดตอัตโนมัติวันละครั้ง · กลับมา ≥ ${HEALTH_MIN_PCT}% = ปิดเอง)`,
    "",
    "| | |",
    "| --- | --- |",
    `| รุ่น | ${safe(s.model)} |`,
    `| Android | ${safe(s.androids)} |`,
    `| ทดสอบ / ตอบ / ดัง | ${s.tests} / ${s.answered} / ${s.rang} (${s.pct ?? "—"}%) |`,
    `| สิทธิ์ที่ไม่ผ่าน | ${failsText(s.fails)} |`,
    `| เวลาถึงเครื่องเฉลี่ย | ${sec(s.avgLatencyMs)} |`,
    `| อัปเดต (เวลาไทย) | ${day} |`,
    "",
    "ตัวเลขรวมจากปุ่ม \"ทดสอบสายเข้า\" ของแอป Android · ไม่มีข้อมูลระบุตัว · ดูทั้งหมดที่ /chat/admin/test-calls",
  ].join("\n");
}

/** บรรทัดสรุปรายสัปดาห์ (คอมเมนต์ใน #android-health) */
export function weeklyLine(stats: ModelStat[], week: string): string {
  const tests = stats.reduce((n, s) => n + s.tests, 0);
  const ans = stats.reduce((n, s) => n + s.answered, 0);
  const yes = stats.reduce((n, s) => n + s.rang, 0);
  const worst = stats.filter((s) => s.pct !== null).sort((a, b) => a.pct! - b.pct! || b.tests - a.tests)[0];
  const fails = Object.fromEntries(PERMS.map((k) => [k, stats.reduce((n, s) => n + s.fails[k], 0)])) as Record<Perm, number>;
  const top = PERMS.reduce<Perm | null>((b, k) => (fails[k] > (b ? fails[b] : 0) ? k : b), null);
  const lat = stats.filter((s) => s.avgLatencyMs !== null);
  const latN = lat.reduce((n, s) => n + s.tests, 0);
  const avg = latN ? lat.reduce((n, s) => n + s.avgLatencyMs! * s.tests, 0) / latN : null;
  return [
    `${week}: สายทดสอบ ${tests} ครั้ง`,
    `ดัง ${ans ? `${Math.round((yes / ans) * 100)}% (${yes}/${ans})` : "—"}`,
    `รุ่นที่แย่สุด ${worst ? `${safe(worst.model)} ${worst.pct}% (${worst.tests} ครั้ง)` : "—"}`,
    `สิทธิ์ที่ไม่ผ่านบ่อยสุด ${top ? `${top} (${fails[top]})` : "—"}`,
    `ถึงเครื่องเฉลี่ย ${sec(avg === null ? null : Math.round(avg))}`,
  ].join(" · ");
}

async function gh(env: Env, f: Fetch, method: string, path: string, body?: unknown): Promise<Record<string, unknown> | Record<string, unknown>[] | null> {
  if (!env.GITHUB_ALERT_TOKEN) return null;
  const repo = env.GITHUB_ALERT_REPO || "wanchalerml/esport-hub";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return null;
  const r = await f(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GITHUB_ALERT_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "aaiixz-arena-call-health",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
  if (!r || !r.ok) {
    console.warn(`call-health: github ${method} ${path.split("?")[0]} → ${r?.status ?? "network"}`);
    return null;
  }
  return (await r.json().catch(() => ({}))) as Record<string, unknown>;
}

async function mark(db: D1Database, kind: string, value: string, now: number) {
  await run(db, "INSERT INTO call_health_runs (kind, value, at) VALUES (?, ?, ?) ON CONFLICT (kind) DO UPDATE SET value = excluded.value, at = excluded.at", kind, value, now);
}
const runOf = (db: D1Database, kind: string) => first<{ value: string }>(db, "SELECT value FROM call_health_runs WHERE kind = ?", kind).then((r) => r?.value ?? null);

export interface HealthReport {
  used: number;
  opened: string[];
  updated: string[];
  closed: string[];
  weekly: string | null;
  done: boolean;
}

/** cron: คืนจำนวน subrequest ภายนอกที่ใช้ (ให้ cron หักจากงบข้อมูลเกม) */
export async function runCallHealth(ctx: Ctx, f: Fetch = fetch): Promise<HealthReport> {
  const now = ctx.now();
  const env = ctx.env;
  const rep: HealthReport = { used: 0, opened: [], updated: [], closed: [], weekly: null, done: false };
  const clock = thClock(now);
  if (clock.hour < HEALTH_HOUR_TH) return rep;
  const dailyDone = (await runOf(ctx.db, "daily")) === clock.day;
  const weeklyDue = clock.dow === 1 && (await runOf(ctx.db, "weekly")) !== clock.week;
  if (dailyDone && !weeklyDue) return { ...rep, done: true };
  const stats = await modelStats(ctx.db, now);
  const left = () => CALL_HEALTH_BUDGET - rep.used;
  const call = async (method: string, path: string, body?: unknown) => {
    if (!env.GITHUB_ALERT_TOKEN) return null;
    rep.used++;
    return gh(env, f, method, path, body);
  };

  // ② รายสัปดาห์ก่อน (1–2 คำขอ) — ให้แผนได้รายงานแม้วันนั้นมีหลายรุ่นต้องอัปเดต
  if (weeklyDue && (!env.GITHUB_ALERT_TOKEN || left() >= 2)) {
    let issue = Number((await runOf(ctx.db, "issue")) ?? 0);
    if (!issue) {
      const found = await call("GET", `/issues?labels=${ANDROID_HEALTH_LABEL}&state=open&per_page=1`);
      issue = Array.isArray(found) && typeof found[0]?.number === "number" ? (found[0].number as number) : 0;
      if (issue) await mark(ctx.db, "issue", String(issue), now);
    }
    // #call-mb-health: MB/นาที สาย 1:1 (7 วัน) ต่อท้ายบรรทัดเดิม — ไม่เพิ่มคำขอ GitHub
    // #mb-week-arrows: ดึง 2 สัปดาห์ในคำสั่งเดียว แล้วแยกสัปดาห์นี้/สัปดาห์ก่อน (created_at = เที่ยงคืนไทย)
    const [from, to] = mbWeekRange(now);
    const mb2 = await all<{ call_key: string; mb_min: number; mode: "normal" | "saver" | "saver3g"; video: 0 | 1; created_at: number }>(
      ctx.db,
      "SELECT call_key, mb_min, mode, video, created_at FROM call_mb_stats WHERE created_at >= ? AND created_at < ? LIMIT 40000",
      from - 7 * 86_400_000,
      to,
    ).catch(() => []);
    const line = `${weeklyLine(stats, clock.week)} | ${mbWeeklyLine(mb2.filter((r) => r.created_at >= from), mb2.filter((r) => r.created_at < from))}`; // บรรทัดเดียวเหมือนเดิม
    if (issue) await call("POST", `/issues/${issue}/comments`, { body: line });
    rep.weekly = line;
    await mark(ctx.db, "weekly", clock.week, now);
  }

  // ① รายวัน: เปิด/อัปเดต/ปิด ต่อรุ่น
  if (!dailyDone) {
    const known = new Map((await all<{ model: string; issue_number: number | null; state: string; updated_at: number }>(ctx.db, "SELECT model, issue_number, state, updated_at FROM call_health_issues")).map((r) => [r.model, r]));
    const byModel = new Map(stats.map((s) => [s.model, s]));
    const todayStart = now - ((now + TH) % 86_400_000);
    let pending = false;
    // ปิด: issue เปิดอยู่ + กลับมา ≥ 80%
    for (const k of known.values()) {
      if (k.state !== "open" || !isHealthy(byModel.get(k.model))) continue;
      if (env.GITHUB_ALERT_TOKEN && left() < 2) {
        pending = true;
        break;
      }
      const s = byModel.get(k.model)!;
      if (k.issue_number) {
        await call("POST", `/issues/${k.issue_number}/comments`, { body: `กลับมาปกติ: 7 วันล่าสุด ดัง ${s.pct}% (${s.rang}/${s.answered}) · ทดสอบ ${s.tests} ครั้ง → ปิดอัตโนมัติ` });
        await call("PATCH", `/issues/${k.issue_number}`, { state: "closed", state_reason: "completed" });
      }
      await run(ctx.db, "UPDATE call_health_issues SET state = 'closed', closed_at = ?, updated_at = ? WHERE model = ?", now, now, k.model);
      rep.closed.push(k.model);
    }
    // เปิด/อัปเดต: รุ่นที่แย่ · ข้ามตัวที่อัปเดตไปแล้ววันนี้ (รอบที่ทำค้างไว้)
    for (const s of stats.filter(isBad)) {
      if (pending) break;
      const k = known.get(s.model);
      if (k?.state === "open" && k.updated_at >= todayStart && k.issue_number) continue;
      if (env.GITHUB_ALERT_TOKEN && left() < (k?.state === "open" ? 1 : 2)) {
        pending = true;
        break;
      }
      const body = issueBody(s, clock.day);
      if (k?.state === "open" && k.issue_number) {
        await call("PATCH", `/issues/${k.issue_number}`, { body });
        await run(ctx.db, "UPDATE call_health_issues SET updated_at = ? WHERE model = ?", now, s.model);
        rep.updated.push(s.model);
        continue;
      }
      // ไม่ซ้ำต่อรุ่น: เคยมี issue (ปิดไปแล้ว) = เปิดอันเดิมกลับมา
      let num = k?.issue_number ?? null;
      if (num) await call("PATCH", `/issues/${num}`, { state: "open", body });
      else {
        const made = await call("POST", "/issues", { title: `[call-health] ${safe(s.model)}: สายทดสอบดัง ${s.pct}%`, body, labels: [CALL_HEALTH_LABEL] });
        num = made && !Array.isArray(made) && typeof made.number === "number" ? made.number : null;
      }
      await run(
        ctx.db,
        `INSERT INTO call_health_issues (model, issue_number, state, opened_at, updated_at) VALUES (?, ?, 'open', ?, ?)
         ON CONFLICT (model) DO UPDATE SET issue_number = coalesce(excluded.issue_number, issue_number), state = 'open', opened_at = excluded.opened_at, updated_at = excluded.updated_at, closed_at = NULL`,
        s.model,
        num,
        now,
        now,
      );
      rep.opened.push(s.model);
      // push แอดมินตอนเปิด (งบ 1 การส่ง/รุ่น)
      const admins = (await all<{ user_id: string }>(ctx.db, "SELECT user_id FROM app_admins")).map((r) => r.user_id);
      if (admins.length && left() > 0) rep.used += await deliver(env, { users: admins, title: "📵 AaiixZ Chat call-health", body: `${safe(s.model)} · ${s.pct}% (${s.rang}/${s.answered})`, url: "/admin/test-calls", tag: "call-health" }, Math.min(2, left()), f).catch(() => 0);
    }
    if (!pending) await mark(ctx.db, "daily", clock.day, now);
  }
  rep.done = (await runOf(ctx.db, "daily")) === clock.day;
  return rep;
}

/** #call-mb-health: ตัวเลขท้ายสายเกิน 90 วัน */
export async function cleanupCallMbStats(ctx: Ctx) {
  await run(ctx.db, "DELETE FROM call_mb_stats WHERE created_at < ?", mbCleanupBefore(ctx.now()));
}
