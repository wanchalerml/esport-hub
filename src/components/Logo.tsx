import { LOGO_ALT, logoSrc } from "@/lib/logo";

/** โลโก้แอป (#esport-logo-rrevx) — SVG ชุดกลาง (มุมโค้งอยู่ในไฟล์แล้ว) */
export function Logo({ size = 32, className, decorative }: { size?: number; className?: string; decorative?: boolean }) {
  return (
    <img
      src={logoSrc()}
      alt={decorative ? "" : LOGO_ALT}
      width={size}
      height={size}
      className={className ? `logo ${className}` : "logo"}
    />
  );
}
