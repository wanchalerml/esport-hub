"use client";
import Link, { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** จุดบอกว่ากำลังเปิดหน้า (แตะแล้วเห็นทันที แม้เน็ตช้า) */
function Pending() {
  const { pending } = useLinkStatus();
  return <span className={pending ? "tab-pending on" : "tab-pending"} aria-hidden />;
}

/**
 * แท็บเมนูหลัก (#esport-speed): prefetch เฉพาะโครงหน้า (loading.tsx) ของ 5 แท็บ → แตะแล้วขึ้นโครงทันที
 * (Next เก็บไว้ในเครื่อง 5 นาที ไม่ยิงซ้ำทุกหน้า) · ลิงก์อื่นยังปิด prefetch (L) ประหยัดโควตา
 */
export function TabLink({ href, className, current, children }: { href: string; className: string; current: boolean; children: ReactNode }) {
  return (
    <Link href={href} className={className} aria-current={current ? "page" : undefined}>
      {children}
      <Pending />
    </Link>
  );
}
