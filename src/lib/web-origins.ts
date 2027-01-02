/**
 * #chat-domain (issue 283): รายการคงที่ของที่อยู่เว็บแชท = SITE_URL (ตัวหลัก มาก่อนเสมอ) + WEB_ORIGINS
 * production: https://arena.aaiixz.com + https://chat.aaiixz.com · ไม่ตั้ง SITE_URL (preview/เครื่อง) = [] → ผู้เรียกใช้ origin ของคำขอเอง
 */
export function webOrigins(env: { SITE_URL?: string; WEB_ORIGINS?: string }): string[] {
  if (!env.SITE_URL) return [];
  const out = [new URL(env.SITE_URL).origin];
  for (const v of (env.WEB_ORIGINS ?? "").split(",")) {
    try {
      const u = new URL(v.trim());
      if (u.protocol === "https:" && !out.includes(u.origin)) out.push(u.origin);
    } catch {
      /* ว่าง/ผิดรูป = ไม่นับ */
    }
  }
  return out;
}

/** origin นี้เป็นที่อยู่รองของแชท (chat.aaiixz.com) ไหม · ตัวหลัก/อื่น ๆ = false */
export const isExtraWebOrigin = (env: { SITE_URL?: string; WEB_ORIGINS?: string }, origin: string): boolean => webOrigins(env).indexOf(origin) > 0;
