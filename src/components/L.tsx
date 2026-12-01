import Link from "next/link";
import type { ComponentProps } from "react";

/** Link ที่ปิด prefetch — ลดคำขอ Worker (โควตา Free 100k/วันใช้ร่วมกับ rrevx) */
export function L(props: ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props} />;
}
