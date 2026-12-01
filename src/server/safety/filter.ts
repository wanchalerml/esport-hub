/**
 * ตัวกรองคำหยาบ + ลิงก์อันตราย (#esport-safety ข้อ 1) — ฟังก์ชันบริสุทธิ์ + โหลดรายการจาก D1 (cache ใน isolate 5 นาที)
 * - อังกฤษ: ตรงทั้งคำ (ไม่สนตัวพิมพ์) · ไทย/จีน/เกาหลี/ลาว: ตรงส่วนของข้อความ (ไม่มีเว้นวรรค/คำติดคำต่อท้าย) — เลือกคำที่ไม่ชนคำปกติ
 * - แสดงเป็น *** · โดเมนในรายการดำ (รวม subdomain) = ส่งข้อความไม่ได้
 */
export type SafetyLang = "th" | "en" | "zh" | "ko" | "lo";
export const SAFETY_LANGS: SafetyLang[] = ["th", "en", "zh", "ko", "lo"];

export interface SafetyLists {
  words: { word: string; lang: SafetyLang }[];
  domains: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function maskProfanity(text: string, words: SafetyLists["words"]): { text: string; masked: boolean } {
  let out = text;
  const en = words.filter((w) => w.lang === "en").map((w) => esc(w.word));
  const th = words.filter((w) => w.lang !== "en").map((w) => esc(w.word));
  if (en.length) out = out.replace(new RegExp(`\\b(?:${en.join("|")})\\b`, "gi"), "***");
  if (th.length) out = out.replace(new RegExp(th.sort((a, b) => b.length - a.length).join("|"), "g"), "***");
  return { text: out, masked: out !== text };
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/gi;

export function extractHosts(text: string): string[] {
  const hosts: string[] = [];
  for (const m of text.match(URL_RE) ?? []) {
    try {
      hosts.push(new URL(/^https?:\/\//i.test(m) ? m : `http://${m}`).hostname.toLowerCase());
    } catch {
      // ไม่ใช่ URL
    }
  }
  return hosts;
}

export function blockedHost(text: string, domains: string[]): string | null {
  for (const h of extractHosts(text)) {
    const hit = domains.find((d) => h === d || h.endsWith(`.${d}`));
    if (hit) return hit;
  }
  return null;
}

export const hasLink = (text: string) => extractHosts(text).length > 0;

let cache: { at: number; lists: SafetyLists } | null = null;
export async function loadSafetyLists(db: D1Database, now = Date.now()): Promise<SafetyLists> {
  if (cache && now - cache.at < 5 * 60_000) return cache.lists;
  const [w, d] = await Promise.all([
    db.prepare("SELECT word, lang FROM safety_words").all<{ word: string; lang: SafetyLang }>(),
    db.prepare("SELECT domain FROM blocked_domains").all<{ domain: string }>(),
  ]);
  const lists = { words: w.results, domains: d.results.map((x) => x.domain) };
  cache = { at: now, lists };
  return lists;
}
export const resetSafetyCache = () => (cache = null);
