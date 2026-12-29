"use client";
import { useEffect, useState } from "react";
import { Icon, IconButton } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import type { ReplyPreview } from "@/realtime/protocol";
import { Quote, type QuoteRules } from "./ReplyReact";

interface P {
  u: UI;
  /** ปักล่าสุดก่อน */
  pins: ReplyPreview[];
  canPin: boolean;
  who: (id: string) => string;
  rulesFor: (author: string | undefined) => QuoteRules;
  onGo: (p: ReplyPreview) => void;
  onUnpin: (id: string) => void;
}

/** #msg-pin-star: แถบหมุดใต้หัวห้อง — แตะ = ไปที่ข้อความ · ปุ่มจำนวน = ดูทั้งหมด/เลิกปัก */
export function PinBar(p: P) {
  const { u, pins, canPin, who, rulesFor, onGo } = p;
  const [open, setOpen] = useState(false);
  const top = pins[0];
  // หมุดหมดแล้ว = ปิดแผ่นจริง ๆ (เดิมค้างสถานะ "เปิด" → มีคนปักใหม่ แผ่นเด้งขึ้นเอง)
  useEffect(() => {
    if (!top) setOpen(false);
  }, [top]);
  if (!top) return null;
  return (
    <>
      <section className="pin-bar" aria-label={u.msgPin.title} data-testid="pin-bar">
        <button type="button" className="quote" title={u.msgReply.jump} onClick={() => onGo(top)}>
          <Icon name="pin" size={18} />
          <Quote u={u} p={top} name={top.author_id ? who(top.author_id) : ""} rules={rulesFor(top.author_id)} />
        </button>
        {(pins.length > 1 || canPin) && (
          <button type="button" className="pin-more" aria-haspopup="dialog" aria-label={u.msgPin.all.replace("{n}", String(pins.length))} onClick={() => setOpen(true)} data-testid="pin-more">
            {pins.length} <Icon name="chevron-down" size={18} />
          </button>
        )}
      </section>
      {open && <PinSheet {...p} onClose={() => setOpen(false)} />}
    </>
  );
}

function PinSheet({ u, pins, canPin, who, rulesFor, onGo, onUnpin, onClose }: P & { onClose: () => void }) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.msgPin.title} onClick={onClose}>
      <div className="card stack sheet-panel" data-testid="pins-sheet" onClick={(e) => e.stopPropagation()}>
        <strong>{u.msgPin.title}</strong>
        <ul className="pin-list">
          {pins.map((x) => (
            <li key={x.id}>
              <button type="button" className="quote" title={u.msgReply.jump} onClick={() => (onClose(), onGo(x))}>
                <Quote u={u} p={x} name={x.author_id ? who(x.author_id) : ""} rules={rulesFor(x.author_id)} />
              </button>
              {canPin && <IconButton name="pin-off" label={u.msgPin.unpin} onClick={() => onUnpin(x.id)} data-testid="pin-remove" />}
            </li>
          ))}
        </ul>
        <div className="sheet-actions">
          <button type="button" className="btn" autoFocus onClick={onClose}>
            {u.fwd.close}
          </button>
        </div>
      </div>
    </div>
  );
}
