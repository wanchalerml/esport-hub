"use client";
import { useRouter } from "next/navigation";
import { askAge } from "./AgeGate";

/** #arena-age-jit-ก: เซิร์ฟเวอร์มีห้อง 18+ แต่ยังไม่มีวันเกิด → ปุ่มเปิดแผ่นถามวันเกิด → กรอกแล้วโหลดรายการห้องใหม่ตามอายุจริง */
export function AgeUnlock({ label }: { label: string }) {
  const router = useRouter();
  return (
    <button type="button" className="btn" data-testid="age-unlock" onClick={async () => { if (await askAge()) router.refresh(); }}>
      {label}
    </button>
  );
}
