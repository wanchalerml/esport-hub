import { LOGO_ALT, logoSrc } from "@/lib/logo";

/** โลโก้แอป (#esport-logo-banner) — เลือกระดับรายละเอียดตามขนาด */
export function Logo({ size = 32, className, decorative }: { size?: number; className?: string; decorative?: boolean }) {
  return (
    <img
      src={logoSrc(size)}
      alt={decorative ? "" : LOGO_ALT}
      width={size}
      height={size}
      className={className ? `logo ${className}` : "logo"}
      style={{ borderRadius: Math.round(size * 0.22) }}
    />
  );
}
