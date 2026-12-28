"use client";
import { useEffect, useRef } from "react";
import { backPending, backSettled, pushLayer, trackBack } from "./back-layers";

/**
 * หน้าทับ (รูป/แผ่น) ที่ปิดได้ด้วยปุ่มย้อนกลับ (#photo-viewer)
 * - เปิด = เพิ่ม history 1 ขั้น (URL เดิม · คง state ของ Next ไว้ ไม่งั้น router โหลดหน้าใหม่) → ย้อนกลับของเบราว์เซอร์ = ปิด อยู่หน้าเดิม
 * - ปิดด้วยปุ่ม/Esc/แตะพื้น = ถอยขั้นที่เพิ่มไว้เอง ไม่ทิ้งขั้นค้าง
 * - ลง window.__arenaBack ด้วย (แอป Android)
 */
export function useBackLayer(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    let alive = true;
    let teardown = () => {};
    const attach = () => {
      const marker = `layer-${Math.random().toString(36).slice(2)}`;
      window.history.pushState(
        { ...(window.history.state ?? {}), __arenaLayer: marker },
        "",
      );
      let popped = false;
      const onPop = () => {
        if (window.history.state?.__arenaLayer === marker) return;
        popped = true;
        closeRef.current();
      };
      window.addEventListener("popstate", onPop);
      const unlayer = pushLayer(
        () => (
          window.history.state?.__arenaLayer === marker
            ? window.history.back()
            : closeRef.current(),
          true
        ),
      );
      teardown = () => {
        window.removeEventListener("popstate", onPop);
        unlayer();
        // ปิดด้วยวิธีอื่นที่ไม่ใช่ย้อนกลับ → ถอยขั้นของเราเอง (ถ้ายังเป็นขั้นบนสุด)
        if (!popped && window.history.state?.__arenaLayer === marker) {
          // จดไว้ว่ากำลังถอย → ผู้ที่จะเปลี่ยนหน้าต่อ (เช่น กดรับสาย) รอ backSettled() ก่อน
          trackBack(
            new Promise<void>((res) => {
              const done = () => (
                window.removeEventListener("popstate", done),
                clearTimeout(t),
                res()
              );
              const t = setTimeout(done, 1000);
              window.addEventListener("popstate", done);
            }),
          );
          window.history.back();
        }
      };
    };
    // #msg-forward: แผ่นหนึ่งปิดแล้วอีกแผ่นเปิดทันที (ตัวเลือกข้อความ → เลือกห้อง) — back ของแผ่นแรกยังไม่จบ
    // ถ้า push ขั้นใหม่ตอนนี้ back นั้นจะถอยขั้นของแผ่นใหม่แทน = ปิดแผ่นใหม่ทันที → รอ back จบก่อนค่อย push
    if (backPending()) void backSettled().then(() => alive && attach());
    else attach();
    return () => {
      alive = false;
      teardown();
    };
  }, [open]);
}
