import { createElement, type CSSProperties, type ReactNode } from "react";
import { ICONS, type IconName } from "@/lib/icon-data";

export type { IconName };

/**
 * ไอคอนเส้นกลางที่เดียวของแอป (#esport-ui-icons) — SVG inline จาก Lucide (ISC/MIT) ไม่โหลดจากโดเมนอื่น
 * ไอคอนเป็นของตกแต่งเสมอ (aria-hidden) · ป้ายสำหรับโปรแกรมอ่านจอใส่ที่ปุ่ม (ใช้ IconButton)
 */
export function Icon({ name, size = 22, className, style }: { name: IconName; size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `icon ${className}` : "icon"}
      style={style}
      data-icon={name}
    >
      {ICONS[name].map(([tag, attrs], i) => createElement(tag, { ...attrs, key: i }))}
    </svg>
  );
}

type Variant = "glass" | "accent" | "danger" | "ok";

/** ปุ่มไอคอนกลม ≥44px · aria-label + title (ข้อความจาก i18n เท่านั้น) */
export function iconButtonProps(label: string, variant: Variant = "glass", extra?: string) {
  return { "aria-label": label, title: label, className: `ibtn ibtn-${variant}${extra ? ` ${extra}` : ""}` };
}

export function IconButton({
  name,
  label,
  variant = "glass",
  className,
  children,
  ...rest
}: { name: IconName; label: string; variant?: Variant; children?: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title">) {
  const p = iconButtonProps(label, variant, className);
  return (
    <button type="button" {...rest} {...p}>
      <Icon name={name} />
      {children}
    </button>
  );
}
