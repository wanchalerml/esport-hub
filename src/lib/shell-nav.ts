/** #arena-nav-chat: ที่อยู่ shell + nav.js (ไม่มี DOM — ใช้ได้ทั้ง layout และ server/security.ts) */
export const DEFAULT_SHELL = "https://app.aaiixz.com";
export const NAV_STUB_SRC = "/chat/arena-nav-stub.js";

const httpsOrigin = (v: string | undefined): string | null => {
  try {
    const u = new URL(String(v ?? "").trim());
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};

type NavEnv = { SHELL_ORIGIN?: string; SHELL_NAV_URL?: string; SSO_SHARED_KEY?: string };
/** earlyCss = <โฟลเดอร์ nav.js>/nav-early.css (สัญญา §3d · #nav-early-css) ตัวแปรหัว/แถบ/rail ก่อน nav.js วาด → กัน CLS */
/** tokensCss = <โฟลเดอร์ nav.js>/tokens.css (#tokens-css) สีกลางของ Arena (--arena-*) · CORS * · CSP style-src อนุญาต origin นี้อยู่แล้ว */
export type NavConfig = { shell: string; navSrc: string; earlyCss: string; tokensCss: string; sso: boolean };

/** shell + ไฟล์ nav.js (SHELL_NAV_URL = ใช้ไฟล์จาก preview ของ shell ระหว่างรอของจริง) + มี SSO ไหม */
export function navConfig(env: NavEnv): NavConfig {
  const shell = httpsOrigin(env.SHELL_ORIGIN) ?? DEFAULT_SHELL;
  let navSrc = `${shell}/_shell/nav.js`;
  try {
    const u = new URL(String(env.SHELL_NAV_URL ?? ""));
    if (u.protocol === "https:") navSrc = u.href;
  } catch {
    /* ใช้ค่าเริ่ม */
  }
  return { shell, navSrc, earlyCss: new URL("nav-early.css", navSrc).href, tokensCss: new URL("tokens.css", navSrc).href, sso: new TextEncoder().encode(String(env.SSO_SHARED_KEY ?? "")).length >= 32 };
}

/** origin ที่ CSP script-src + style-src ต้องอนุญาต (nav.js + nav-early.css ของ shell · โฟลเดอร์เดียวกัน) */
export const navScriptOrigin = (env: NavEnv): string => new URL(navConfig(env).navSrc).origin;

