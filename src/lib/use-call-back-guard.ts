"use client";
import { useEffect, useRef } from "react";

/**
 * #call-bg-keep-fix2: อยู่ในสาย/ห้องเสียง กดย้อนกลับ (เบราว์เซอร์ · แอป Android ที่เรียก goBack()) = อยู่หน้าเดิม สายไม่หลุด
 * - เริ่มสาย = เพิ่ม history 1 ขั้น (URL เดิม · คง state ของ Next ไว้ ไม่งั้น router โหลดหน้าใหม่)
 * - ย้อนมาโดน = เติมขั้นกลับ + onBlocked() (ขึ้นข้อความ "กำลังโทรอยู่ กดวางสายเพื่อจบ")
 * - สายจบ = ถอยขั้นของเราเอง (ถ้ายังบนสุด) ไม่ทิ้งขั้นค้าง
 * - รวมกับหน้าทับ (useBackLayer ของ #194) ได้: หน้าทับเพิ่มขั้นซ้อนบนขั้นนี้ → ย้อนกลับปิดหน้าทับก่อน (ถอยมาโดนขั้นของเรา = ไม่ทำอะไร)
 */
export function useCallBackGuard(active: boolean, onBlocked: () => void) {
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  useEffect(() => {
    if (!active) return;
    const marker = `call-${Math.random().toString(36).slice(2)}`;
    const push = () => window.history.pushState({ ...(window.history.state ?? {}), __arenaCall: marker }, "");
    push();
    const onPop = () => {
      const s = window.history.state as { __arenaCall?: string; __arenaLayer?: string } | null;
      if (s?.__arenaCall === marker || s?.__arenaLayer) return;
      push();
      blocked.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if ((window.history.state as { __arenaCall?: string } | null)?.__arenaCall === marker) window.history.back();
    };
  }, [active]);
}
