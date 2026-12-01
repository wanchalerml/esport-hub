/**
 * คะแนนเกมยอดนิยมต่อโซน (#esport-p3 ข้อ 1) — ฟังก์ชันบริสุทธิ์ (test ได้ · CPU น้อย คำนวณตอนเปิดหน้า ไม่เขียน D1)
 * คะแนน = 60% กิจกรรมสมาชิกในโซน 7 วัน + 25% อันดับ Twitch + 15% ผู้เล่น Steam (ถ้ามี)
 * - โซนที่สมาชิก > 5,000 คน: ข้อมูลสมาชิก 80% (ที่เหลือแบ่ง Twitch:Steam ตามสัดส่วนเดิม)
 * - ส่วนที่ไม่มีข้อมูล (ไม่มี key / เกมไม่อยู่บน Steam) → ตัดออกแล้วเกลี่ยน้ำหนักส่วนที่เหลือ
 * - เกมในเครือ (affiliate) ไม่ถูกส่งเข้ามาคำนวณ
 * น้ำหนักตั้งได้ด้วย var GAME_SCORE_WEIGHTS (JSON)
 */
export interface ScoreWeights {
  member: number;
  twitch: number;
  steam: number;
  bigZoneMember: number;
  bigZoneThreshold: number;
}
export const DEFAULT_WEIGHTS: ScoreWeights = { member: 0.6, twitch: 0.25, steam: 0.15, bigZoneMember: 0.8, bigZoneThreshold: 5000 };

export function parseWeights(raw: string | undefined): ScoreWeights {
  if (!raw) return DEFAULT_WEIGHTS;
  try {
    const w = { ...DEFAULT_WEIGHTS, ...(JSON.parse(raw) as Partial<ScoreWeights>) };
    const ok = [w.member, w.twitch, w.steam, w.bigZoneMember].every((n) => typeof n === "number" && n >= 0 && n <= 1);
    return ok ? w : DEFAULT_WEIGHTS;
  } catch {
    return DEFAULT_WEIGHTS;
  }
}

/** น้ำหนักจริงของโซน (โซนใหญ่ → สมาชิก 80%) */
export function zoneWeights(w: ScoreWeights, zoneMembers: number): { member: number; twitch: number; steam: number } {
  if (zoneMembers <= w.bigZoneThreshold) return { member: w.member, twitch: w.twitch, steam: w.steam };
  const rest = 1 - w.bigZoneMember;
  const ext = w.twitch + w.steam || 1;
  return { member: w.bigZoneMember, twitch: (rest * w.twitch) / ext, steam: (rest * w.steam) / ext };
}

export interface GameSignal {
  gameId: string;
  /** กิจกรรมสมาชิกในโซน 7 วัน (ถ่วงแล้ว) */
  activity: number;
  twitchRank: number | null;
  steamPlayers: number | null;
}

export interface GameScore {
  gameId: string;
  score: number; // 0–100
  parts: { member: number; twitch: number | null; steam: number | null };
}

/** กิจกรรมถ่วง: ข้อความ ×1 · คนเข้ากลุ่ม ×5 · โพสต์หาทีม ×10 · กำลังเล่นตอนนี้ ×20 · เกมโปรด ×5 */
export function activityOf(a: { messages: number; joins: number; lfg: number; playing: number; favorites: number }): number {
  return a.messages + 5 * a.joins + 10 * a.lfg + 20 * a.playing + 5 * a.favorites;
}

export function rankGames(signals: GameSignal[], opts: { zoneMembers: number; weights?: ScoreWeights; twitchTotal?: number }): GameScore[] {
  const w = zoneWeights(opts.weights ?? DEFAULT_WEIGHTS, opts.zoneMembers);
  const twitchN = opts.twitchTotal ?? 100;
  const maxAct = Math.max(0, ...signals.map((s) => s.activity));
  const maxSteam = Math.max(0, ...signals.map((s) => s.steamPlayers ?? 0));
  const twitchAvailable = signals.some((s) => s.twitchRank !== null);
  const out: GameScore[] = [];
  for (const s of signals) {
    const member = maxAct > 0 ? s.activity / maxAct : 0;
    const twitch = twitchAvailable ? (s.twitchRank !== null ? Math.max(0, (twitchN - s.twitchRank + 1) / twitchN) : 0) : null;
    const steam = s.steamPlayers !== null && maxSteam > 0 ? Math.log10(1 + s.steamPlayers) / Math.log10(1 + maxSteam) : null;
    let num = w.member * member;
    let den = w.member;
    if (twitch !== null) {
      num += w.twitch * twitch;
      den += w.twitch;
    }
    if (steam !== null) {
      num += w.steam * steam;
      den += w.steam;
    }
    const score = den > 0 ? (num / den) * 100 : 0;
    if (score > 0) out.push({ gameId: s.gameId, score: Math.round(score * 10) / 10, parts: { member, twitch, steam } });
  }
  return out.sort((a, b) => b.score - a.score || a.gameId.localeCompare(b.gameId));
}

/** slug/name_key จากชื่อเกม */
export const nameKey = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
