/**
 * ภาษาที่รองรับ (#esport-i18n · Kelvin 1 ธ.ค. 2569): ไทย · อังกฤษ · จีนตัวย่อ · เกาหลี · ลาว · เวียดนาม (#arena-lang-vi · 7 ธ.ค. 2569)
 * ไฟล์แปลแยกต่อภาษาใน ./locales/<locale>.ts (โหลดเฉพาะภาษาที่ใช้ผ่าน ./server.ts)
 * zh-Hans / ko / lo / vi = machine draft รอคนตรวจ (docs/i18n-review.md)
 */
export const locales = ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "th";
export type { Dict } from "./locales/th";

/** ชื่อภาษาในภาษานั้นเอง (ไม่แปล) */
export const LOCALE_NAMES: Record<Locale, string> = { th: "ไทย", en: "English", "zh-Hans": "简体中文", ko: "한국어", lo: "ລາວ", vi: "Tiếng Việt" };

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (locales as readonly string[]).includes(v);

/** ข้อความกฎหมาย/ยินยอมมีเฉพาะร่าง th/en (ห้ามแปลถ้อยคำกฎหมายเอง) → ภาษาอื่นแสดงฉบับอังกฤษ */
export const legalLocale = (l: Locale): "th" | "en" => (l === "th" ? "th" : "en");

/** Accept-Language → locale (เรียงตาม q) · zh-* ทั้งหมดใช้จีนตัวย่อ */
export function fromAcceptLanguage(header: string | null | undefined): Locale | null {
  const items = (header ?? "")
    .split(",")
    .map((p) => {
      const [tag, ...params] = p.trim().split(";");
      const q = Number(params.find((x) => x.trim().startsWith("q="))?.split("=")[1] ?? "1");
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0 };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of items) {
    const base = tag.split("-")[0];
    if (base === "zh") return "zh-Hans";
    if (base === "th" || base === "en" || base === "ko" || base === "lo" || base === "vi") return base;
  }
  return null;
}

/** โซนประเทศ → ภาษาเริ่มต้น (ใช้เมื่อไม่มี cookie/Accept-Language ที่รู้จัก) */
export function fromZone(zone: string | null | undefined): Locale | null {
  switch (zone) {
    case "th": return "th";
    case "cn": case "tw": case "hk": return "zh-Hans";
    case "kr": return "ko";
    case "la": return "lo";
    case "vn": return "vi";
    case null: case undefined: case "": return null;
    default: return "en";
  }
}

/** ?lang=<locale> ในลิงก์ (เช่นแชร์ลิงก์ภาษาเวียดนาม) → ตั้ง cookie แล้วพากลับ URL เดิมที่ไม่มี lang · ไม่ใช่ภาษาที่รองรับ = ไม่ทำอะไร */
export function langFromQuery(url: URL): { locale: Locale; clean: string } | null {
  const l = url.searchParams.get("lang");
  if (!isLocale(l)) return null;
  const u = new URL(url);
  u.searchParams.delete("lang");
  return { locale: l, clean: u.pathname + u.search + u.hash };
}
