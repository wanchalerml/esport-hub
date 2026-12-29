/**
 * #chat-search (issue #207 PR 2): กติกาคำค้นที่ใช้ทั้ง server (DO) และหน้าเว็บ (ไฮไลต์)
 * ค้นแบบ "มีข้อความนี้อยู่ข้างใน" — ไทย/ลาว/จีนไม่มีเว้นวรรค จึงไม่ใช้ตัวตัดคำ · % และ _ เป็นตัวอักษรธรรมดา (ใช้ instr ไม่ใช่ LIKE)
 */
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 64;
export const SEARCH_PAGE = 30;

/** คำค้นที่ใช้ได้ · null = สั้นเกินไป (นับเป็นตัวอักษร Unicode ไม่ใช่ไบต์) */
export function cleanQuery(q: unknown): string | null {
  if (typeof q !== "string") return null;
  const t = [...q.slice(0, 1000).normalize("NFC").trim()].slice(0, SEARCH_MAX).join("").trim();
  return [...t].length >= SEARCH_MIN ? t : null;
}

const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const title = (s: string) => s.replace(/(^|\s)(\S)/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** lower() ของ SQLite แปลงแค่ A–Z → ตัวมีเครื่องหมาย (đ/Đ · é/É) ต้องลองทุกแบบที่พบบ่อย · NFD = ข้อความจากบางเครื่องของ Apple */
export function queryVariants(q: string): string[] {
  const low = q.toLowerCase();
  const forms = [q, low, q.toUpperCase(), title(low), low.replace(/^\S/u, (c) => c.toUpperCase())];
  return [...new Set(forms.flatMap((f) => [f, f.normalize("NFD")]).map(asciiLower))];
}

/** ช่วงที่ตรงคำค้นในข้อความ [เริ่ม, จบ) — ใช้ไฮไลต์ */
export function matchRanges(text: string, q: string): [number, number][] {
  const out: [number, number][] = [];
  const low = text.toLowerCase();
  const same = low.length === text.length; // บางตัว (İ) ยาวขึ้นเมื่อเป็นตัวเล็ก → ตำแหน่งเพี้ยน = เทียบตรงตัว
  const hay = same ? low : text;
  for (const n of new Set([same ? q.toLowerCase() : q, (same ? q.toLowerCase() : q).normalize("NFD")])) {
    for (let i = hay.indexOf(n); i >= 0 && n && out.length < 200; i = hay.indexOf(n, i + n.length)) out.push([i, i + n.length]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
/** ลิงก์ในข้อความ (แบบเดียวกับที่ฟองทำเป็นลิงก์) ไม่ซ้ำ */
export const linksIn = (text: string): string[] => [...new Set(text.match(URL_RE) ?? [])];

/** ตัดข้อความยาวให้เห็นคำที่ค้นอยู่กลาง ๆ · ไม่ตัดกลางลิงก์ (หน้าเว็บต้องซ่อนลิงก์ทั้งเส้นให้ผู้เยาว์ได้) และไม่ผ่าอีโมจิ */
export function snippet(text: string, q: string, before = 40, after = 120): string {
  const at = matchRanges(text, q)[0]?.[0] ?? 0;
  let a = Math.max(0, at - before);
  let b = Math.min(text.length, at + q.length + after);
  for (const m of text.matchAll(URL_RE)) {
    const [s, e] = [m.index, m.index + m[0].length];
    if (s < a && e > a) a = s;
    if (s < b && e > b) b = e;
  }
  const low = (i: number) => i > 0 && i < text.length && text.charCodeAt(i) >= 0xdc00 && text.charCodeAt(i) <= 0xdfff;
  if (low(a)) a--;
  if (low(b)) b++;
  return `${a > 0 ? "…" : ""}${text.slice(a, b).replace(/\s+/g, " ")}${b < text.length ? "…" : ""}`;
}
