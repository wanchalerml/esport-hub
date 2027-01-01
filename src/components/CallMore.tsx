"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type { UI } from "@/i18n/ui";
import { CALL_TEXT_MAX } from "@/lib/call-text-size";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import { useOutsideClose } from "@/lib/use-outside-close";
import { Icon } from "./Icon";

/**
 * #call-ui: แผ่น "เพิ่มเติม" ในหน้าสาย — ขึ้นแทนแถวปุ่ม 4 ปุ่ม โดยปุ่มวางสายยังอยู่ใต้แผ่นเสมอ
 * ปุ่มย้อนกลับ/Esc/กากบาท = ปิดแผ่น (ไม่วางสาย) · โฟกัสเข้าแผ่นตอนเปิด
 */
export function CallMore({ u, size, onSize, onClose, children }: { u: UI; size: number; onSize: (n: number) => void; onClose: () => void; children: ReactNode }) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const box = useRef<HTMLElement | null>(null);
  useOutsideClose(true, onClose, [box], { keys: false });
  const x = useRef<HTMLButtonElement | null>(null);
  useEffect(() => x.current?.focus({ preventScroll: true }), []);
  const names = [u.callUi.s0, u.callUi.s1, u.callUi.s2, u.callUi.s3];
  return (
    <section ref={box} className="call-more" role="dialog" aria-label={u.callUi.more} data-testid="call-more-sheet">
      <header>
        <h2>{u.callUi.more}</h2>
        <button ref={x} type="button" className="call-more-x" aria-label={u.close} title={u.close} onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      {children}
      <div className="call-item size" role="group" aria-label={u.callUi.textSize}>
        <span>
          {u.callUi.textSize}
          <b aria-live="polite" data-testid="call-text-name">{names[size]}</b>
        </span>
        <button type="button" aria-label={u.callUi.smaller} title={u.callUi.smaller} data-testid="call-text-smaller" aria-disabled={size === 0} onClick={() => onSize(size - 1)}>
          {u.callUi.glyph}−
        </button>
        <button type="button" className="big" aria-label={u.callUi.larger} title={u.callUi.larger} data-testid="call-text-larger" aria-disabled={size === CALL_TEXT_MAX} onClick={() => onSize(size + 1)}>
          {u.callUi.glyph}+
        </button>
      </div>
    </section>
  );
}
