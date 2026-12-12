/**
 * ส่ง event realtime ถึงผู้ใช้ (#esport-realtime) — ผ่าน UserHub DO ของแต่ละคน
 * ผู้เรียกต้องกรองสิทธิ์แล้ว (เป็นสมาชิกห้อง · ไม่บล็อกกัน · ผู้เยาว์/คนแปลกหน้า) · ล้มเหลว = ข้าม (หน้าเว็บมี fallback ถามเป็นระยะ)
 * โควตา Free: 1 คน = 1 DO request ต่อ event → จำกัดผู้รับต่อ event (MAX_FANOUT) · คนที่เปิดห้องนั้นอยู่ไม่ต้องส่งซ้ำ
 */
import type { HubEvent, HubPulse } from "@/realtime/user-hub";
import type { Env } from "./env";

export const MAX_FANOUT = 50;

export const hubOf = (env: Env, userId: string) => env.USER_HUB.get(env.USER_HUB.idFromName(userId));

/** เหมือน notifyUsers แต่คืนจำนวนแท็บที่ "เห็นอยู่" แยกต่อคน (ใช้ตัดสินว่าต้อง push ไหม) */
export async function notifyUsersEach(env: Env, userIds: Iterable<string>, ev: HubEvent | ((uid: string) => HubEvent)): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!env.USER_HUB) return out;
  const ids = [...new Set(userIds)].slice(0, MAX_FANOUT);
  const res = await Promise.allSettled(ids.map((u) => hubOf(env, u).notify(typeof ev === "function" ? ev(u) : ev)));
  ids.forEach((u, i) => {
    const r = res[i];
    out.set(u, r.status === "fulfilled" ? r.value : 0);
  });
  return out;
}

/** event ชั่วคราว (#typing-status) — ไม่เก็บใน hub · ล้มเหลว = ข้าม */
export async function pulseUsers(env: Env, userIds: Iterable<string>, ev: HubPulse): Promise<void> {
  if (!env.USER_HUB) return;
  const ids = [...new Set(userIds)].slice(0, MAX_FANOUT);
  await Promise.allSettled(ids.map((u) => hubOf(env, u).pulse(ev)));
}

/** แท็บที่ผู้ใช้เปิดแอปเห็นอยู่ (0 = จอดับ/ปิดแอป) */
export async function visibleTabs(env: Env, userId: string): Promise<number> {
  if (!env.USER_HUB) return 0;
  return hubOf(env, userId).visible().catch(() => 0);
}

export async function notifyUsers(env: Env, userIds: Iterable<string>, ev: HubEvent | ((uid: string) => HubEvent)): Promise<number> {
  if (!env.USER_HUB) return 0;
  const ids = [...new Set(userIds)].slice(0, MAX_FANOUT);
  const res = await Promise.allSettled(ids.map((u) => hubOf(env, u).notify(typeof ev === "function" ? ev(u) : ev)));
  // คืนจำนวนแท็บที่หน้าแสดงอยู่รวม (0 = ไม่มีใครเห็นแอปอยู่ · จอดับ/ซ่อน ไม่นับ)
  return res.reduce((n, r) => n + (r.status === "fulfilled" ? r.value : 0), 0);
}

export async function kickUser(env: Env, userId: string, reason?: string) {
  if (!env.USER_HUB) return;
  await hubOf(env, userId).kick(reason).catch(() => 0);
}
