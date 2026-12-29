/**
 * #stt-correct-rate (superapp-95): อัตราแก้คำถอดเสียง ต่อภาษา ต่อสัปดาห์ + CER โดยประมาณจากคู่ที่แก้
 * เก็บตัวเลขอย่างเดียว (ไม่มีเนื้อความ/ไอดีผู้ใช้) · ทำงานแม้สวิตช์เก็บคู่ปิด · ผิดพลาด = ไม่กระทบการส่ง/ถอด/แก้
 */
import { spokenLang } from "./speech-lang";
import { requireAppAdmin } from "../authz";
import type { Ctx } from "../ctx";
import { all, run } from "../db";
import { listSttAlerts } from "./stt-alert";

const LANGS = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;
export const STT_RATE_WEEKS = 8;
/** ผลวัด eval 8 ธ.ค. 2569 (esport-dev-85) = จุดอ้างอิงก่อนแก้ · en = WER */
export const STT_EVAL_BASELINE = { date: "2026-12-08", cer: { th: 13.2, lo: 99.8 } as Record<string, number>, wer: { en: 5.0 } as Record<string, number> };

/** วันจันทร์ของสัปดาห์ (เวลาไทย UTC+7) เป็น YYYY-MM-DD */
export function weekOf(ms: number): string {
  const d = new Date(ms + 7 * 3_600_000);
  const day = (d.getUTCDay() + 6) % 7; // จันทร์ = 0
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}
const langKey = (l: string | null | undefined) => (l && (LANGS as readonly string[]).includes(l) ? l : "auto");
const chars = (s: string) => Array.from(s.normalize("NFC")).length;

/** ระยะแก้ระดับตัวอักษร (Levenshtein) · ตัดที่ 1,500 ตัวต่อข้าง (ข้อความเสียง ≤ 5 นาที) */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a.normalize("NFC")).slice(0, 1500);
  const y = Array.from(b.normalize("NFC")).slice(0, 1500);
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}

type Delta = Partial<Record<"voice_n" | "transcribed_n" | "corrected_n" | "hyp_chars" | "fix_hyp_chars" | "fix_ref_chars" | "edit_chars", number>>;
async function bump(db: D1Database, lang: string | null | undefined, d: Delta, now = Date.now()) {
  const cols = Object.keys(d) as (keyof Delta)[];
  if (!cols.length) return;
  try {
    await run(
      db,
      `INSERT INTO stt_weekly (week, lang, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})
       ON CONFLICT (week, lang) DO UPDATE SET ${cols.map((c) => `${c} = max(0, ${c} + excluded.${c})`).join(", ")}`,
      weekOf(now),
      langKey(lang),
      ...cols.map((c) => d[c] ?? 0),
    );
  } catch {
    // ตัวเลขสถิติพลาด = ไม่ทำให้ส่ง/ถอดเสียงพัง
  }
}

/** ส่งข้อความเสียง (ภาษา = ภาษาพูดที่ตั้งไว้ → ภาษา UI · ยังไม่ดูข้อความในห้อง) */
export async function countVoice(db: D1Database, uid: string) {
  await bump(db, await spokenLang(db, uid), { voice_n: 1 });
}
/** ถอดเสียงครั้งแรกของคลิป */
export async function countTranscribed(db: D1Database, lang: string | null, text: string) {
  await bump(db, lang, { transcribed_n: 1, hyp_chars: chars(text) });
}
/** #stt-spoken-lang: ถอดใหม่เป็นภาษาอื่น = ย้ายคลิปไปนับที่ภาษาใหม่ (ถอนยอดภาษาเดิมถ้ายังอยู่ในสัปดาห์นี้) */
export async function countRedo(db: D1Database, was: { lang: string | null; orig: string; prev: string | null }, lang: string | null, text: string) {
  if (was.prev !== null) await countCorrection(db, was.lang, was.orig, was.prev, was.orig, false);
  await run(db, "UPDATE stt_weekly SET transcribed_n = max(0, transcribed_n - 1), hyp_chars = max(0, hyp_chars - ?) WHERE week = ? AND lang = ?", chars(was.orig), weekOf(Date.now()), langKey(was.lang)).catch(() => {});
  await countTranscribed(db, lang, text);
}
/**
 * แก้คำถอด: นับต่อคลิป · ครั้งแรก = +1 · แก้ซ้ำ = ปรับระยะแก้ตามคำใหม่ · แก้กลับเท่าคำเดิม = ถอนออก
 * prev = คำในคลิปก่อนแก้รอบนี้ (null = ยังไม่เคยถูกแก้)
 */
export async function countCorrection(db: D1Database, lang: string | null, orig: string, prev: string | null, fixed: string, edited: boolean) {
  const was = prev === null ? null : { ref: chars(prev), dist: editDistance(orig, prev) };
  const now = edited ? { ref: chars(fixed), dist: editDistance(orig, fixed) } : null;
  if (!was && !now) return;
  const o = chars(orig);
  await bump(db, lang, {
    corrected_n: (now ? 1 : 0) - (was ? 1 : 0),
    fix_hyp_chars: (now ? o : 0) - (was ? o : 0),
    fix_ref_chars: (now?.ref ?? 0) - (was?.ref ?? 0),
    edit_chars: (now?.dist ?? 0) - (was?.dist ?? 0),
  });
}

type Row = { week: string; lang: string; voice_n: number; transcribed_n: number; corrected_n: number; hyp_chars: number; fix_hyp_chars: number; fix_ref_chars: number; edit_chars: number };
export type RateCell = { week: string; lang: string; voice: number; transcribed: number; corrected: number; rate: number | null; cer_fixed: number | null; cer_est: number | null };

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
export function toCell(r: Row): RateCell {
  // CER โดยประมาณ: ถือว่าคลิปที่ไม่ถูกแก้ = ถอดถูก (ขอบล่าง) · ตัวอ้างอิง = คำถอดทั้งหมด − คำเดิมของคลิปที่แก้ + คำที่แก้
  const ref = r.hyp_chars - r.fix_hyp_chars + r.fix_ref_chars;
  return {
    week: r.week,
    lang: r.lang,
    voice: r.voice_n,
    transcribed: r.transcribed_n,
    corrected: r.corrected_n,
    rate: pct(r.corrected_n, r.transcribed_n),
    cer_fixed: pct(r.edit_chars, r.fix_ref_chars),
    cer_est: pct(r.edit_chars, ref),
  };
}

/** แอดมิน: 8 สัปดาห์ล่าสุด (รวมสัปดาห์นี้) · ตัวเลขอย่างเดียว */
export async function sttRate(ctx: Ctx, now = Date.now()) {
  await requireAppAdmin(ctx);
  const weeks = Array.from({ length: STT_RATE_WEEKS }, (_, i) => weekOf(now - (STT_RATE_WEEKS - 1 - i) * 7 * 86_400_000));
  const rows = await all<Row>(ctx.db, "SELECT * FROM stt_weekly WHERE week >= ? ORDER BY week, lang", weeks[0]);
  const langs = [...LANGS, "auto"].filter((l) => rows.some((r) => r.lang === l));
  return { weeks, langs, cells: rows.map(toCell), baseline: STT_EVAL_BASELINE, min_sample: 50, alerts: await listSttAlerts(ctx.db, now) };
}
