"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { callBusy } from "@/lib/call-line";
import { popDepth, trackPath } from "@/lib/nav-depth";
import { Icon } from "./Icon";
import { L } from "./L";

/** ปุ่ม ← : มาจากหน้าในแอป = ย้อนประวัติจริง (ตรงกับปุ่ม back ระบบ) · เปิดลิงก์ตรง = ไปหน้าแม่แบบ replace */
export function BackLink({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  return (
    <L
      href={href}
      replace
      className="back"
      aria-label={label}
      title={label}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        // #call-stay: อยู่ในสาย 1:1 ที่หน้าห้องของสาย = ไปหน้ารายการ (สายตามไป) ไม่ถอยประวัติ (ถอย = โดนขั้นกันย้อนของสาย)
        if (callBusy() && (window.history.state as { __arenaCall?: string } | null)?.__arenaCall) {
          e.preventDefault();
          return router.push(href);
        }
        if (popDepth()) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      <Icon name="arrow-left" />
    </L>
  );
}

/** วางครั้งเดียวใน layout: นับการเปลี่ยนหน้า */
export function NavTracker() {
  const path = usePathname();
  useEffect(() => trackPath(path), [path]);
  return null;
}
