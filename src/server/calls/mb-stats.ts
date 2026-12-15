/**
 * #call-mb-health (Kelvin 15 ธ.ค. 12:19): ตัวเลขท้ายสาย 1:1 → D1 call_mb_stats → สรุปรายสัปดาห์ใน issue #android-health เดิม
 * เก็บแค่ MB/นาที (ส่ง+รับ) · ความยาวสาย (จากเวลาของ DO ไม่เชื่อ client) · โหมด · ชนิดเน็ต · P2P/TURN · วิดีโอไหม
 * ไม่มี user id/ชื่อ/เบอร์/เนื้อหาสาย · call_key = hash ย่อของ callId (นับสายไม่ซ้ำ)
 */
export const MB_STATS_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
const TH_OFFSET_MS = 7 * 3_600_000;
/** วันที่เวลาไทย YYYY-MM-DD */
export function thaiDay(ms: number): string {
  return new Date(ms + TH_OFFSET_MS).toISOString().slice(0, 10);
}
/** เที่ยงคืนวันไทยของเวลานั้น (ms) — created_at เก็บแค่นี้ ไม่เก็บเวลาจริง (Kelvin 15 ธ.ค. 14:2x) */
export function thaiMidnight(ms: number): number {
  return Math.floor((ms + TH_OFFSET_MS) / DAY_MS) * DAY_MS - TH_OFFSET_MS;
}
/** สรุปจันทร์: 7 วันไทยเต็มก่อนวันนี้ [from, to) — ไม่เพี้ยนเพราะ created_at เป็นเที่ยงคืน */
export function mbWeekRange(now: number): [number, number] {
  const to = thaiMidnight(now);
  return [to - 7 * DAY_MS, to];
}
/** ลบเมื่อเกิน 90 วันไทยเต็ม */
export function mbCleanupBefore(now: number): number {
  return thaiMidnight(now) - MB_STATS_RETENTION_DAYS * DAY_MS;
}
export type MbMode = "normal" | "saver" | "saver3g";
export interface MbReport {
  bytes: number;
  mode: MbMode;
  net: "cellular" | "wifi" | null;
  route: "p2p" | "turn";
  video: boolean;
}
export interface MbRow {
  dur_s: number;
  mb_min: number;
  mode: MbMode;
  net: "cellular" | "wifi" | null;
  route: "p2p" | "turn";
  video: 0 | 1;
}

const MODES = new Set(["normal", "saver", "saver3g"]);

/** ตรวจข้อความจาก client (รับเฉพาะช่องที่รู้จัก) · null = ทิ้ง */
export function parseMbReport(m: Record<string, unknown>): MbReport | null {
  const bytes = Number(m.bytes);
  if (!Number.isFinite(bytes) || bytes < 0 || bytes > 50e9) return null;
  if (typeof m.mode !== "string" || !MODES.has(m.mode)) return null;
  const net = m.net === "cellular" || m.net === "wifi" ? m.net : null;
  if (m.route !== "p2p" && m.route !== "turn") return null;
  return { bytes, mode: m.mode as MbMode, net, route: m.route, video: m.video === true };
}

/** แถวที่จะเก็บ: ความยาวสายจาก DO (activeAt→endedAt) · สั้นกว่า 5 วิ = ไม่เก็บ · ใช้ TURN จริงถ้า DO บังคับ relay */
export function mbRow(r: MbReport, durMs: number, forcedRelay: boolean): MbRow | null {
  const dur = Math.round(durMs / 1000);
  if (dur < 5 || dur > 86_400) return null;
  const mbMin = Math.min(200, Math.round((r.bytes / 1e6 / (dur / 60)) * 100) / 100);
  return { dur_s: dur, mb_min: mbMin, mode: r.mode, net: r.net, route: forcedRelay ? "turn" : r.route, video: r.video ? 1 : 0 };
}

export async function callKey(callId: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(callId)));
  return [...h.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** ค่ากลาง/P90 (nearest-rank) */
export function pct(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

const MODE_TH: Record<MbMode, string> = { normal: "ปกติ", saver: "ประหยัด", saver3g: "ประหยัด3g" };

type WeekRow = Pick<MbRow, "mb_min" | "mode" | "video"> & { call_key: string };

/** #mb-week-arrows (Kelvin 15 ธ.ค. 17:45): ค่ากลางสัปดาห์นี้เทียบสัปดาห์ก่อน ▲ เพิ่ม / ▼ ลด / = เท่าเดิม (ต่างกัน < 0.05) · ไม่มีข้อมูลสัปดาห์ก่อน = ไม่ใส่ลูกศร */
export function weekArrow(cur: number | null, prev: number | null): string {
  if (cur === null || prev === null) return "";
  const d = Math.round((cur - prev) * 100) / 100;
  if (Math.abs(d) < 0.05) return " =";
  return d > 0 ? ` ▲${d}` : ` ▼${-d}`;
}

/** 1 บรรทัดต่อท้ายสรุปจันทร์: จำนวนสาย + ค่ากลาง/P90 MB/นาที แยกโหมด (วิดีโอ/เสียงแยก) + ลูกศรค่ากลางเทียบสัปดาห์ก่อน */
export function mbWeeklyLine(rows: WeekRow[], prev: WeekRow[] = []): string {
  const calls = new Set(rows.map((r) => r.call_key)).size;
  if (!rows.length) return "MB สาย 1:1: ยังไม่มีข้อมูล";
  const pick = (rs: WeekRow[], video: 0 | 1, mode: MbMode) => rs.filter((r) => r.video === video && r.mode === mode).map((r) => r.mb_min);
  const parts: string[] = [];
  for (const video of [1, 0] as const) {
    for (const mode of ["normal", "saver", "saver3g"] as const) {
      const v = pick(rows, video, mode);
      if (!v.length) continue;
      parts.push(`${video ? "วิดีโอ" : "เสียง"}${MODE_TH[mode]} ${pct(v, 50)}/${pct(v, 90)} (${v.length})${weekArrow(pct(v, 50), pct(pick(prev, video, mode), 50))}`);
    }
  }
  return `MB สาย 1:1 ${calls} สาย · MB/นาที ค่ากลาง/P90 (จำนวนฝั่ง) ▲▼ค่ากลางเทียบสัปดาห์ก่อน: ${parts.join(" · ")}`;
}
