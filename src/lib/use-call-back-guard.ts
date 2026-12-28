"use client";
import { useEffect, useRef } from "react";
import { backSettled } from "./back-layers";

type St = { __arenaCall?: string; __arenaLayer?: string } | null;

/**
 * #call-bg-keep-fix2: อยู่ในสาย/ห้องเสียง กดย้อนกลับ (เบราว์เซอร์ · แอป Android ที่เรียก goBack()) = อยู่หน้าเดิม สายไม่หลุด
 * - เริ่มสาย = เพิ่ม history 1 ขั้น (URL เดิม · คง state ของ Next ไว้ ไม่งั้น router โหลดหน้าใหม่)
 * - ย้อนมาโดน = เติมขั้นกลับ + onBlocked() (ขึ้นข้อความ "กำลังโทรอยู่ กดวางสายเพื่อจบ")
 * - สายจบ = ถอยขั้นของเราเอง (ถ้ายังบนสุด) ไม่ทิ้งขั้นค้าง
 * - ใช้ร่วมกับหน้าทับ (use-back-layer · back-layers): **ไม่ลงเป็น layer** → window.__arenaBack() ระหว่างสายยังคืน "background"
 *   (แอปพับ) · รูปเปิดซ้อนบนขั้นนี้ = ย้อนกลับปิดรูปก่อน (ถอยมาโดนขั้นของเรา = ไม่ทำอะไร) · รูปกำลังถอยขั้นของมัน = รอให้จบก่อนเพิ่มขั้น
 */
export function useCallBackGuard(active: boolean, onBlocked: () => void) {
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  useEffect(() => {
    if (!active) return;
    const marker = `call-${Math.random().toString(36).slice(2)}`;
    const push = () => {
      const { __arenaLayer: _layer, ...rest } = (window.history.state ?? {}) as Record<string, unknown>;
      void _layer;
      window.history.pushState({ ...rest, __arenaCall: marker }, "");
    };
    let alive = true;
    let pushed = false;
    const onPop = () => {
      const s = window.history.state as St;
      if (!pushed || s?.__arenaCall === marker || s?.__arenaLayer) return;
      push();
      blocked.current();
    };
    void backSettled().then(() => {
      if (!alive) return;
      push();
      pushed = true;
      window.addEventListener("popstate", onPop);
    });
    return () => {
      alive = false;
      window.removeEventListener("popstate", onPop);
      const s = window.history.state as St;
      if (!pushed || s?.__arenaCall !== marker) return;
      if (!s.__arenaLayer) return window.history.back();
      // #call-ui: สายจบตอนแผ่นเพิ่มเติม/ตัวดูจอยังเปิด → แผ่นถอยขั้นของมันก่อน แล้วค่อยถอยขั้นของสาย (ไม่ทิ้งขั้นค้าง)
      setTimeout(() => {
        void backSettled().then(() => {
          const now = window.history.state as St;
          if (now?.__arenaCall === marker && !now.__arenaLayer) window.history.back();
        });
      }, 0);
    };
  }, [active]);
}
