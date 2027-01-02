/** #qr-scan-ios: ส่วนที่ไม่ใช้ DOM (unit test บน workerd) — ตรวจลิงก์เชิญ · ถอด QR จากพิกเซล */

export const INVITE_ORIGINS = ["https://arena.aaiixz.com", "https://app.aaiixz.com", "https://chat.aaiixz.com"];
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** ข้อความจาก QR → token ลิงก์เชิญ (null = ไม่ใช่ลิงก์เพิ่มเพื่อน Arena) */
export function inviteToken(text: string, here?: string): string | null {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return null;
  }
  const ok = [...INVITE_ORIGINS, ...(here ? [here] : [])];
  if (!ok.includes(u.origin) || u.username || u.password) return null;
  const m = u.pathname.match(/^(?:\/chat)?\/f\/([^/]+)\/?$/);
  return m && TOKEN.test(m[1]) ? m[1] : null;
}

type JsQr = typeof import("jsqr").default;
/** ถอด QR จากพิกเซล RGBA (แยกไว้ให้ unit test ใช้ได้โดยไม่ต้องมี DOM) */
export function decodeRgba(jsQR: JsQr, img: { data: Uint8ClampedArray; width: number; height: number }): string | null {
  return jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

