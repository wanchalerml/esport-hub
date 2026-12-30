import { LOGO_ALT, logoSrc } from "@/lib/logo";

/** โลโก้ AaiixZ — SVG ชุดกลาง · ปกติ = ตัว A ล้วน (#ui-refresh-chat) · app = ไอคอนแอปในกล่อง (หน้าติดตั้ง) */
export function Logo({ size = 32, className, decorative, app }: { size?: number; className?: string; decorative?: boolean; app?: boolean }) {
  return (
    <img
      src={logoSrc(app)}
      alt={decorative ? "" : LOGO_ALT}
      width={size}
      height={size}
      className={className ? `logo ${className}` : "logo"}
    />
  );
}
