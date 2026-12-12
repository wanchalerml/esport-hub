/**
 * #invite-to-superapp (Kelvin 16:30 12 ธ.ค. "เพื่อนกดลิงก์เพิ่มเพื่อนแล้วเข้า super apps เลย ไม่ได้เข้าแค่แอปแชท"):
 * ลิงก์/QR เพิ่มเพื่อน = FRIEND_LINK_ORIGIN/chat/f/<token> (production = https://app.aaiixz.com → แชทใน Super Apps · route app.aaiixz.com/chat* เดิม)
 * ไม่ตั้ง FRIEND_LINK_ORIGIN (preview/เครื่อง) = origin ของเว็บนี้เหมือนเดิม
 * ลิงก์เก่าที่แจกไปแล้ว (arena.aaiixz.com/chat/f/… และ /f/…) → 302 ไปโดเมนใหม่ (inviteRedirect ใน worker.ts)
 */
export const FRIEND_PATH = /^(?:\/chat)?\/f\/([A-Za-z0-9_-]{1,128})\/?$/;

export function friendLinkOrigin(env: { FRIEND_LINK_ORIGIN?: string }, fallback: string): string {
  try {
    const u = new URL(String(env.FRIEND_LINK_ORIGIN ?? ""));
    if (u.protocol === "https:") return u.origin;
  } catch {
    /* ไม่ตั้ง */
  }
  return fallback.replace(/\/+$/, "");
}

export const friendLinkUrl = (origin: string, token: string) => `${origin}/chat/f/${encodeURIComponent(token)}`;

/** ลิงก์เพิ่มเพื่อนที่เปิดบนโดเมนอื่น (ลิงก์เก่า) → URL บนโดเมน Super Apps · ไม่ใช่ลิงก์เพื่อน/อยู่โดเมนใหม่แล้ว/ไม่ตั้งค่า = null */
export function inviteRedirect(url: URL, env: { FRIEND_LINK_ORIGIN?: string }): string | null {
  const m = url.pathname.match(FRIEND_PATH);
  if (!m) return null;
  const to = friendLinkOrigin(env, "");
  if (!to || to === url.origin) return null;
  return friendLinkUrl(to, m[1]) + url.search;
}
