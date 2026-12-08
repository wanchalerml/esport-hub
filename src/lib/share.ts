/**
 * #arena-share-target: แชร์ลิงก์เข้าแชท — รับเฉพาะลิงก์จากเว็บในเครือ (กันลิงก์อันตราย/สแปม)
 * ใช้ทั้งหน้า /share (ตรวจก่อนส่ง) และการ์ดตัวอย่างในห้องแชท (แสดงการ์ดเฉพาะลิงก์ในรายการนี้ · ไม่ดึงข้อมูลจากเว็บปลายทาง)
 */
export const SHARE_SITES: Record<string, string> = {
  "https://rrevx.com": "RRevX",
  "https://app.aaiixz.com": "AaiixZ Super Apps",
};
const MAX_URL = 2048;
const URL_IN_TEXT = /https:\/\/[^\s<>"']+/;

/** ลิงก์ที่แชร์ได้ → URL ปกติ (https · origin ในรายการ · ไม่มี user:pass) · ไม่ผ่าน = null */
export function allowedShareUrl(raw: string | null | undefined): string | null {
  if (!raw || raw.length > MAX_URL) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || !(u.origin in SHARE_SITES)) return null;
  return u.toString();
}

export type ShareInput = { url?: string | null; text?: string | null; title?: string | null };
export type ShareParsed = { url: string | null; blocked: boolean; text: string };

/**
 * อ่านค่าจาก share target (Android มักใส่ลิงก์มาใน text) · ข้อความที่เหลือ = text/title ที่ไม่ใช่ลิงก์
 * blocked = มีลิงก์แต่ไม่อยู่ในรายการ → ห้ามส่ง
 */
export function parseShare({ url, text, title }: ShareInput): ShareParsed {
  const t = (text ?? "").slice(0, 2000);
  const candidate = url?.trim() || t.match(URL_IN_TEXT)?.[0] || null;
  const ok = allowedShareUrl(candidate);
  const rest = (candidate ? t.replace(candidate, "") : t).trim() || (title ?? "").trim().slice(0, 200);
  return { url: ok, blocked: !!candidate && !ok, text: rest };
}

/** การ์ดในห้องแชท: ชื่อเว็บ + ที่อยู่ย่อ (ไม่โหลดอะไรจากภายนอก) */
export function shareCard(href: string): { site: string; label: string } | null {
  const ok = allowedShareUrl(href);
  if (!ok) return null;
  const u = new URL(ok);
  let path = u.pathname + u.search;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* %xx เสีย → แสดงแบบเข้ารหัส */
  }
  path = path.replace(/\/$/, "");
  return { site: SHARE_SITES[u.origin], label: `${u.host}${path.length > 60 ? `${path.slice(0, 57)}…` : path}` };
}
