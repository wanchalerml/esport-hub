"use client";
import { api } from "@/lib/api";
import { isIos } from "@/lib/install";

/** สถานะ push ของผู้ใช้ (GET /api/push) */
export type PushStatus = {
  enabled: boolean;
  publicKey: string | null;
  devices: number;
  app_devices: number;
  hide_content: boolean;
  calls: boolean;
  msgs: boolean;
};

/** สภาพเครื่อง: ok · ไม่รองรับ · iPhone ที่ยังไม่ติดตั้งลงหน้าจอโฮม · ผู้ใช้บล็อกไว้ */
export type PushEnv = "ok" | "unsupported" | "ios-install" | "denied";

const fromB64u = (s: string) => {
  const p = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(p + "===".slice((p.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export function pushEnv(): PushEnv {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isIos(navigator.userAgent, navigator.maxTouchPoints) && !standalone) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ok";
}

export const loadPushStatus = () => api<PushStatus>("/chat/api/push");

export async function currentSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * เปิด push — เรียกจากปุ่มที่ผู้ใช้กดเท่านั้น (ห้ามขอสิทธิ์เอง)
 * คืน status ใหม่ + subscription หรือ "denied"/"dismissed" ถ้าผู้ใช้ไม่อนุญาต
 */
export async function enablePush(publicKey: string): Promise<{ st: PushStatus; sub: PushSubscription } | "denied" | "dismissed"> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "dismissed";
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(publicKey) as unknown as BufferSource }));
  const st = await api<PushStatus>("/chat/api/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()) });
  return { st, sub };
}

export async function disablePush(sub: PushSubscription) {
  await api("/chat/api/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
  await sub.unsubscribe();
}

export const setPushPrefs = (p: Partial<Pick<PushStatus, "hide_content" | "calls" | "msgs">>) =>
  api<PushStatus>("/chat/api/push/prefs", { method: "PUT", body: JSON.stringify(p) });
