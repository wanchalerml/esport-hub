"use client";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * #call-ui: แถวปุ่มของหน้าสาย — ปุ่มวงกลมเท่ากันเรียงแถวเดียว · ป้ายยาวกว่าช่อง (ตัวหนังสือใหญ่ × TextZoom ของเครื่อง × ภาษา) = แบ่ง 2 ช่อง/แถว ป้ายจึงไม่ถูกตัด
 * วัดจากของจริง เพราะ textZoom ของ WebView ไม่ขยายหน่วย em/px ที่ CSS ใช้คิดความกว้าง
 */
export function CallActions({ ringing, children }: { ringing?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      delete el.dataset.wide;
      // ปุ่มวาง (เต็มแถวของตัวเอง) ไม่นับ · ป้ายที่ล้นช่อง = scrollWidth > clientWidth
      const over = [...el.querySelectorAll<HTMLElement>(ringing ? ".cb-tx" : ".call-btn:not(.end) .cb-tx")].some((t) => t.scrollWidth > t.clientWidth + 1);
      if (over) el.dataset.wide = "1";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const mo = new MutationObserver(fit); // ปุ่มลำโพงโผล่ทีหลัง · ป้ายไมค์/กล้องเปลี่ยน · ขนาดตัวหนังสือเปลี่ยน
    mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [ringing]);
  return (
    <div ref={ref} className={`call-actions${ringing ? " ringing" : ""}`}>
      {children}
    </div>
  );
}
