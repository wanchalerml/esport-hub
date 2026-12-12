/**
 * #stt-correct-alert (superapp-101): สัปดาห์ที่จบแล้ว อัตราแก้คำถอดเสียง > 30% ของคลิปที่ถอด (ตัวอย่าง ≥ 50) ในภาษาใด
 *   → web push แอดมิน + GitHub issue ป้าย `stt-alert` (รายการให้แผน) ครั้งเดียวต่อ (สัปดาห์, ภาษา)
 *   → แอดมินกด "ประเมินโมเดลฟรี" ในหน้า /admin/stt-rate: ถอดคู่ที่ตรวจแล้วของภาษานั้นซ้ำด้วยโมเดลฟรีบน Workers AI แล้วเทียบ CER
 * ไม่สลับโมเดลเอง (คนตัดสิน) · Azure Speech เสียเงิน = แสดงเป็นตัวเลือกให้ Kelvin ตัดสินเท่านั้น ไม่เรียกใช้
 * issue/push มีแค่ ภาษา/สัปดาห์/ตัวเลข (repo สาธารณะ)
 */
import { requireAppAdmin } from "../authz";
import { AppError, notFound } from "../errors";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { aiUsageToday } from "../translate/core";
import { STT_EVAL_CANDIDATES, STT_SHARE, runWhisperCandidate, sttTurboNeurons } from "../translate/stt";
import { gh } from "./client-error-alert";
import { deliver } from "./push";
import { STT_EVAL_BASELINE, editDistance, toCell, weekOf } from "./stt-stats";
import { vocabFor } from "./stt-pairs";

export const STT_ALERT_RATE = 30; // %
export const STT_ALERT_MIN = 50; // คลิปที่ถอดในสัปดาห์
export const STT_EVAL_CLIPS = 8; // ต่อรอบ (subrequest: R2 + AI × 3 โมเดล ≤ 50)
export const STT_ALERT_LABEL = "stt-alert";
const WEEK = 7 * 86_400_000;
type Fetch = typeof fetch;

type Row = Parameters<typeof toCell>[0];
export type SttAlert = { week: string; lang: string; rate: number; sample: number; created_at: number; issue_number: number | null; eval: EvalResult | null; eval_at: number | null };
export type EvalResult = { clips: number; models: { id: string; cer: number | null; failed: number }[] };

/** cron (ทุกชั่วโมง · ไม่ซ้ำ): ตรวจสัปดาห์ที่เพิ่งจบ */
export async function checkSttAlerts(ctx: Ctx, f: Fetch = fetch): Promise<string[]> {
  const week = weekOf(ctx.now() - WEEK);
  const rows = await all<Row>(ctx.db, "SELECT * FROM stt_weekly WHERE week = ? AND transcribed_n >= ?", week, STT_ALERT_MIN);
  const fired: string[] = [];
  for (const r of rows) {
    const c = toCell(r);
    if (c.rate == null || c.rate <= STT_ALERT_RATE) continue;
    const ins = await ctx.db.prepare("INSERT INTO stt_alerts (week, lang, rate, sample, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(week, c.lang, c.rate, c.transcribed, ctx.now()).run();
    if (ins.meta.changes !== 1) continue;
    fired.push(c.lang);
    const base = STT_EVAL_BASELINE.cer[c.lang] ?? STT_EVAL_BASELINE.wer[c.lang];
    const issue = await gh(ctx.env, f, "/issues", {
      title: `[stt-alert] ${c.lang} แก้คำถอด ${c.rate}% (สัปดาห์ ${week})`,
      labels: [STT_ALERT_LABEL],
      body: [
        `อัตราแก้คำถอดเสียงเกิน ${STT_ALERT_RATE}% (#stt-correct-alert)`,
        "",
        "| | |",
        "| --- | --- |",
        `| ภาษา | \`${c.lang}\` |`,
        `| สัปดาห์ (จันทร์ เวลาไทย) | ${week} |`,
        `| ถอด / ถูกแก้ | ${c.transcribed} / ${c.corrected} (${c.rate}%) |`,
        `| CER โดยประมาณ | ${c.cer_est ?? "–"}% (เฉพาะคลิปที่แก้ ${c.cer_fixed ?? "–"}%) |`,
        `| ฐาน eval ${STT_EVAL_BASELINE.date} | ${base ?? "–"}% |`,
        "",
        "ขั้นต่อไป: แอดมินกด \"ประเมินโมเดลฟรี\" ที่ /chat/admin/stt-rate · ไม่สลับโมเดลเอง · Azure Speech (เสียเงิน) = Kelvin ตัดสิน",
        "ตัวเลขอย่างเดียว ไม่มีเนื้อความ/ตัวตนผู้ใช้",
      ].join("\n"),
    });
    if (issue?.number) await run(ctx.db, "UPDATE stt_alerts SET issue_number = ? WHERE week = ? AND lang = ?", issue.number, week, c.lang);
    const admins = (await all<{ user_id: string }>(ctx.db, "SELECT user_id FROM app_admins")).map((a) => a.user_id);
    if (admins.length) await deliver(ctx.env, { users: admins, title: "⚠️ STT", body: `${c.lang} · ${c.rate}% / ${c.transcribed} (${week})`, url: "/admin/stt-rate", tag: `stt-alert-${week}-${c.lang}` }, 5, f).catch(() => 0);
  }
  return fired;
}

export async function listSttAlerts(db: D1Database, now = Date.now()): Promise<SttAlert[]> {
  const rows = await all<Omit<SttAlert, "eval"> & { eval_json: string | null }>(
    db,
    "SELECT week, lang, rate, sample, created_at, issue_number, eval_json, eval_at FROM stt_alerts WHERE week >= ? ORDER BY week DESC, lang",
    weekOf(now - 8 * WEEK),
  );
  return rows.map(({ eval_json, ...r }) => ({ ...r, eval: eval_json ? (JSON.parse(eval_json) as EvalResult) : null }));
}

/** แอดมิน: ถอดคู่ที่ตรวจแล้ว (ล่าสุด ≤ 8 คลิป) ซ้ำด้วยโมเดลฟรีทุกตัว · ใช้โควตาถอดเสียงเดียวกัน · ผลเป็น CER ต่อโมเดล */
export async function evalFreeModels(ctx: Ctx, week: string, lang: string): Promise<EvalResult> {
  await requireAppAdmin(ctx);
  const a = await first<{ week: string }>(ctx.db, "SELECT week FROM stt_alerts WHERE week = ? AND lang = ?", week, lang);
  if (!a) throw notFound();
  if (!ctx.env.VOICE_REC) throw new AppError("storage_unavailable", 503);
  const pairs = await all<{ r2_key: string; fixed: string; dur_ms: number }>(
    ctx.db,
    "SELECT r2_key, fixed, dur_ms FROM stt_pairs WHERE lang = ? AND review = 'approved' ORDER BY updated_at DESC LIMIT ?",
    lang, STT_EVAL_CLIPS,
  );
  const seconds = pairs.reduce((s, p) => s + Math.ceil(p.dur_ms / 1000), 0) * STT_EVAL_CANDIDATES.length;
  const cost = sttTurboNeurons(seconds);
  const usage = await aiUsageToday(ctx.db, ctx.now());
  const stt = (await first<{ n: number }>(ctx.db, "SELECT stt_neurons AS n FROM ai_usage_daily WHERE day = ?", usage.day))?.n ?? 0;
  if (usage.neurons + cost > usage.limit || stt + cost > usage.limit * STT_SHARE) throw new AppError("transcribe_quota", 429);
  const prompt = (await vocabFor(ctx.db, lang)).join(", ") || undefined;
  const acc = STT_EVAL_CANDIDATES.map((c) => ({ id: c.id, edits: 0, ref: 0, failed: 0 }));
  let clips = 0;
  for (const p of pairs) {
    const obj = await ctx.env.VOICE_REC.get(p.r2_key);
    if (!obj) continue;
    const audio = await obj.arrayBuffer();
    clips++;
    for (const [i, c] of STT_EVAL_CANDIDATES.entries()) {
      try {
        const hyp = (await runWhisperCandidate(ctx.env, c, audio, lang, prompt)).trim();
        acc[i].edits += editDistance(hyp, p.fixed);
        acc[i].ref += Array.from(p.fixed.normalize("NFC")).length;
      } catch {
        acc[i].failed++;
      }
    }
  }
  if (cost > 0)
    await run(ctx.db, "INSERT INTO ai_usage_daily (day, neurons, requests, stt_neurons) VALUES (?1, ?2, 1, ?2) ON CONFLICT (day) DO UPDATE SET neurons = neurons + ?2, requests = requests + 1, stt_neurons = stt_neurons + ?2", usage.day, cost);
  const result: EvalResult = { clips, models: acc.map((m) => ({ id: m.id, cer: m.ref ? Math.round((m.edits / m.ref) * 1000) / 10 : null, failed: m.failed })) };
  await run(ctx.db, "UPDATE stt_alerts SET eval_json = ?, eval_at = ? WHERE week = ? AND lang = ?", JSON.stringify(result), ctx.now(), week, lang);
  return result;
}

/** cron: เก็บ 6 เดือน */
export async function cleanupSttAlerts(ctx: Ctx) {
  await run(ctx.db, "DELETE FROM stt_alerts WHERE created_at < ?", ctx.now() - 26 * WEEK);
}
