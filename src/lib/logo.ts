/**
 * โลโก้ธงทัพโรมัน (#esport-logo-banner · Kelvin อนุมัติ 2 ธ.ค. 2569 01:37) — 3 ระดับให้ชัดทุกขนาด
 * ใหญ่ (≥96px บนจอ เช่นหน้าแรก/login) · กลาง (24–95px header/เมนู/ติดตั้งแอป) · เล็ก (<24px)
 * ไฟล์ static โดเมนเดียวกันเท่านั้น · สร้างด้วย scripts/make-logo.py + scripts/make-icons.py
 */
export const LOGO_SRC = "/icons/arena-icon.svg";
export const LOGO_MD = "/icons/arena-icon-md.svg";
export const LOGO_SM = "/icons/arena-icon-sm.svg";
export const LOGO_ALT = "AaiixZ Arena";

export function logoSrc(size: number): string {
  return size >= 96 ? LOGO_SRC : size >= 24 ? LOGO_MD : LOGO_SM;
}
