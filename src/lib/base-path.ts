/**
 * #arena-chat-same-origin (Kelvin 8 ธ.ค. 19:53 · ภาพ Android หน้าต่างซ้อน) — แชททั้งแอปอยู่ใต้ /chat
 * app.aaiixz.com/chat/* (Worker route เดียวกับ shell = origin เดียว ไม่มีหน้าต่างซ้อน) และ arena.aaiixz.com/chat/* (เว็บเดิม)
 * Next basePath ใส่ /chat ให้ Link/router/redirect เอง · URL ที่เขียนเอง (fetch/WebSocket/<a>/<img>/push/สื่อ) ต้องผ่าน withBase()
 * ไฟล์นี้ไม่มี DOM/Next → ใช้ได้ทั้ง server, worker, client, test
 */
export const BASE_PATH = "/chat";

/** "/api/x" → "/chat/api/x" · ซ้ำได้ (มี /chat แล้วไม่เติมอีก) · URL เต็ม/"//"/ค่าว่าง คืนเดิม */
export function withBase(p: string): string {
  if (!p.startsWith("/") || p.startsWith("//")) return p;
  if (p === BASE_PATH || p.startsWith(`${BASE_PATH}/`) || p.startsWith(`${BASE_PATH}?`)) return p;
  return BASE_PATH + p;
}

/** "/chat/api/x" → "/api/x" (ใช้ใน Worker ก่อนส่งต่อให้ router ของ API) · ไม่มี /chat คืนเดิม */
export function stripBase(p: string): string {
  if (p === BASE_PATH) return "/";
  return p.startsWith(`${BASE_PATH}/`) ? p.slice(BASE_PATH.length) : p;
}
