/**
 * ปุ่มติดตั้งแอป (#esport-install · Kelvin 1 ธ.ค. 2569) — ฟังก์ชันบริสุทธิ์ (test ได้)
 * - Android/Chrome/Edge/Samsung: ใช้ beforeinstallprompt → prompt()
 * - iPhone/iPad Safari: ไม่มี prompt → คำแนะนำ แชร์ → เพิ่มไปยังหน้าจอโฮม
 * - เปิดในแอป LINE/Facebook/Messenger/Instagram/TikTok (in-app browser): ติดตั้งไม่ได้ → ให้เปิดใน Chrome/Safari
 */
export type InstallMode = "installed" | "prompt" | "ios" | "inapp" | "manual";

export const BANNER_SNOOZE_MS = 7 * 24 * 3600_000;
export const BANNER_KEY = "install-banner-dismissed-at";

export function isInAppBrowser(ua: string): boolean {
  return /\bLine\/|FBAN|FBAV|FB_IAB|Messenger|Instagram|musical_ly|TikTok|Bytedance|KAKAOTALK|MicroMessenger/i.test(ua);
}

export function isIos(ua: string, maxTouchPoints = 0): boolean {
  // iPadOS 13+ รายงานตัวเองเป็น Macintosh → ดูจอสัมผัส
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
}

export function installMode(o: { ua: string; standalone: boolean; installed: boolean; hasPrompt: boolean; maxTouchPoints?: number }): InstallMode {
  if (o.standalone || o.installed) return "installed";
  if (isInAppBrowser(o.ua)) return "inapp";
  if (o.hasPrompt) return "prompt";
  if (isIos(o.ua, o.maxTouchPoints)) return "ios";
  return "manual";
}

/** แถบบน /home: แสดงเมื่อติดตั้งได้จริง (prompt/ios/inapp) และไม่ได้กดปิดภายใน 7 วัน */
export function showBanner(mode: InstallMode, dismissedAt: number | null, now: number): boolean {
  if (mode === "installed" || mode === "manual") return false;
  return dismissedAt === null || now - dismissedAt >= BANNER_SNOOZE_MS;
}

/** แชร์จอได้ไหม (#esport-screenshare) — มือถือส่วนใหญ่ไม่มี getDisplayMedia */
export function canShareScreen(): boolean {
  if (typeof navigator === "undefined") return false;
  const md = (navigator as unknown as { mediaDevices?: { getDisplayMedia?: unknown } }).mediaDevices;
  return typeof md?.getDisplayMedia === "function";
}
