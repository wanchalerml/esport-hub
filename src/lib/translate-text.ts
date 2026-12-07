/** ตรวจภาษา + กันส่วนที่ห้ามแปล (#esport-translate) — ใช้ได้ทั้ง client/server (ไม่มีโค้ด server) */
/** ภาษาที่ตรวจได้จากตัวอักษร (ฟรี · ไม่ต้องเรียก AI) — ภาษาละตินอื่นนับเป็น en */
export type Lang = "th" | "lo" | "ko" | "zh" | "ja" | "en" | "ru" | "ar" | "vi" | "unknown";
export function detectLang(text: string): Lang {
  const t = text.replace(/https?:\/\/\S+|@[a-z0-9_]+|[\p{Extended_Pictographic}\p{P}\p{S}\d\s]/giu, "");
  if (!t) return "unknown";
  const count = (re: RegExp) => (t.match(re) ?? []).length;
  const n = t.length;
  const scores: [Lang, number][] = [
    ["th", count(/[฀-๿]/g)],
    ["lo", count(/[຀-໿]/g)],
    ["ko", count(/[가-힯ᄀ-ᇿ㄰-㆏]/g)],
    ["ja", count(/[぀-ヿ]/g) * 2],
    ["zh", count(/[一-鿿]/g)],
    ["ru", count(/[Ѐ-ӿ]/g)],
    ["ar", count(/[؀-ۿ]/g)],
    ["vi", count(/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi) * 3],
    ["en", count(/[A-Za-z]/g)],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  const [best, score] = scores[0];
  if (score / n < 0.3) return "unknown";
  if (best === "en" && scores.find((s) => s[0] === "vi")![1] > 0) return "vi";
  return best;
}

/** ภาษา UI ของผู้อ่าน → รหัสของ m2m100 */
export const UI_TO_LANG: Record<string, Lang> = { th: "th", en: "en", "zh-Hans": "zh", ko: "ko", lo: "lo", vi: "vi" };

/** แทนส่วนที่ห้ามแปลด้วยตัวยึด [[0]] [[1]] … */
const PROTECT = /(https?:\/\/\S+|@[a-z0-9_]{3,24}|\p{Extended_Pictographic}(?:‍\p{Extended_Pictographic}|️)*)/giu;
export function protect(text: string, extraTerms: string[] = []): { text: string; slots: string[] } {
  const slots: string[] = [];
  let out = text.replace(PROTECT, (m) => `[[${slots.push(m) - 1}]]`);
  for (const term of extraTerms) {
    if (term.length < 3) continue;
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    out = out.replace(re, (m) => `[[${slots.push(m) - 1}]]`);
  }
  return { text: out, slots };
}
export function restore(text: string, slots: string[]): string {
  const used = new Set<number>();
  let out = text.replace(/\[\[\s*(\d+)\s*\]\]/g, (m, i) => {
    const k = Number(i);
    if (slots[k] === undefined) return "";
    used.add(k);
    return slots[k];
  });
  // ตัวยึดหายระหว่างแปล → ต่อท้ายของเดิม (ไม่ให้ลิงก์/แท็กหาย)
  const missing = slots.filter((_, i) => !used.has(i));
  if (missing.length) out = `${out} ${missing.join(" ")}`;
  return out.trim();
}

