"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { backSettled } from "@/lib/back-layers";
import { callBusy } from "@/lib/call-line";
import { setCallTicket, type CallMedia } from "@/lib/call-ticket";
import { PHONE_ICON, VIDEO_ICON } from "@/lib/icon-style";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";

/**
 * ถามก่อนโทรทุกครั้ง → เปิดห้องพร้อมตั๋วใช้ครั้งเดียวเดิม (?call=) ห้องเป็นคนโทรและตรวจสิทธิ์เอง (บล็อก/โทรไม่ได้ = เข้าห้องเฉย ๆ)
 */
export function CallBackSheet({ u, row, media, onClose }: { u: UI; row: ChatRow; media: CallMedia; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const went = useRef(false); // แตะรัว = โทรครั้งเดียว
  const [going, setGoing] = useState(false);
  useBackLayer(!going, onClose);
  useEscape(true, onClose);
  const title = u.callBackTo.replace("{name}", () => row.title);
  const go = () => {
    if (went.current) return;
    if (callBusy()) return setBusy(true);
    went.current = true;
    // แผ่นยังบังจออยู่จนห้องเปิด: แตะรัวครั้งที่สองต้องไม่ทะลุไปโดนเมนู/แถวข้างล่าง
    flushSync(() => setGoing(true));
    // รอขั้น history ของแผ่นนี้ถอยจบก่อน ไม่งั้น back ดึงห้องที่เพิ่งเปิดทิ้ง
    void backSettled().then(() => {
      setCallTicket(row.room, media);
      router.push(`/c/${encodeURIComponent(row.room)}?call=${media}`);
      setTimeout(onClose, 400); // คอม: รายการแชทอยู่ต่อข้างห้อง
    });
  };
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={onClose} data-testid="row-callback">
      <div className="card stack sheet-panel" onClick={(e) => e.stopPropagation()}>
        <strong className="pin-sheet-title">
          <Avatar name={row.title} size={32} src={row.avatar_url} /> <span>{title}</span>
        </strong>
        {busy && (
          <p className="error" role="alert" data-testid="row-callback-busy">
            {u.callStay.busy}
          </p>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" autoFocus onClick={onClose}>
            {u.cancel}
          </button>
          <button type="button" className="btn btn-primary" onClick={go} data-testid="row-callback-go">
            <Icon name={media === "video" ? VIDEO_ICON : PHONE_ICON} size={20} /> {u.callBack}
          </button>
        </div>
      </div>
    </div>
  );
}
