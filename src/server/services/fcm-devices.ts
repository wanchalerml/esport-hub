/**
 * #perm-state-report (แผน v38): super admin ดูเครื่อง Android ของบัญชีหนึ่ง + สถานะสิทธิ์ 4 ข้อ → รู้ว่าสายไม่เด้งเพราะข้อไหน
 * ห้ามคืน/แสดง/log token FCM · ไม่คืนอีเมล · ค่าสิทธิ์เก่ากว่า 30 วัน = "ไม่ทราบ" · ทุกครั้งที่เปิดดูบันทึก admin_audit (ไม่มี token)
 */
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { forbidden } from "../errors";
import { audit, isSuperAdmin } from "../safety/traffic";

export const PERM_STALE_MS = 30 * 86_400_000;
/** ลำดับสาเหตุที่ทำให้สายไม่เด้ง (สำคัญสุดก่อน) */
export const PERM_ORDER = ["fullScreen", "battery", "notif", "sound"] as const;
export type PermKey = (typeof PERM_ORDER)[number];

export interface FcmDeviceRow {
  model: string | null;
  sdk: number | null;
  app: string;
  ver: string | null;
  /** true/false = ผล · null = ไม่ทราบ (ไม่เคยรายงาน หรือเก่ากว่า 30 วัน) */
  perms: Record<PermKey, boolean | null>;
  permsAt: number | null;
  stale: boolean;
  updatedAt: number;
  lastOkAt: number | null;
  /** #apk-project-check: projectId ที่ APK ส่งมา (null = แอปรุ่นเก่า) */
  apkProject: string | null;
  /** สิทธิ์ที่ไม่ผ่าน เรียงตาม PERM_ORDER */
  blocked: PermKey[];
}

/** สรุป "สายอาจไม่เด้งเพราะ …" ต่อเครื่อง (ข้อแรกใน blocked = สาเหตุหลัก) · ไม่มีข้อที่ไม่ผ่าน = null */
export function blockedPerms(perms: Record<PermKey, boolean | null>): PermKey[] {
  return PERM_ORDER.filter((k) => perms[k] === false);
}

interface Raw {
  model: string | null;
  sdk: number | null;
  app: string;
  ver: string | null;
  n: number | null;
  f: number | null;
  b: number | null;
  s: number | null;
  perms_at: number | null;
  updated_at: number;
  last_ok_at: number | null;
  apk_project: string | null;
}

export function toDevice(r: Raw, now: number): FcmDeviceRow {
  const stale = r.perms_at === null || now - r.perms_at > PERM_STALE_MS;
  const bit = (v: number | null) => (stale || v === null ? null : v === 1);
  const perms = { notif: bit(r.n), fullScreen: bit(r.f), battery: bit(r.b), sound: bit(r.s) };
  return { model: r.model, sdk: r.sdk, app: r.app, ver: r.ver, perms, permsAt: r.perms_at, stale, updatedAt: r.updated_at, lastOkAt: r.last_ok_at, apkProject: r.apk_project ?? null, blocked: blockedPerms(perms) };
}

/** user = id · อีเมลตรงตัว · username ตรงตัว · ไม่พบ = null */
export async function fcmDevicesForAdmin(ctx: Ctx, userRef: string) {
  if (!(await isSuperAdmin(ctx))) throw forbidden("super_admin_only");
  const ref = userRef.trim().slice(0, 200);
  if (!ref) return null;
  const u = await first<{ id: string; name: string | null }>(
    ctx.db,
    "SELECT u.id AS id, coalesce(p.display_name, p.username) AS name FROM users u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = ?1 OR u.email = ?1 OR p.username = ?1 LIMIT 1",
    ref,
  );
  if (!u) return null;
  const rows = await all<Raw>(
    ctx.db,
    `SELECT model, android_sdk AS sdk, app, ver, perm_notif AS n, perm_full_screen AS f, perm_battery AS b, perm_sound AS s, perms_at, updated_at, last_ok_at, apk_project
     FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20`,
    u.id,
  );
  const now = ctx.now();
  await audit(ctx, "fcm_devices_view", { user_id: u.id, devices: rows.length });
  return { user: { id: u.id, name: u.name }, devices: rows.map((r) => toDevice(r, now)) };
}
