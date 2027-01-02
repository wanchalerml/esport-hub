"use client";
import { useEffect, useRef, useState } from "react";
import { ChatPicker, type PickChat } from "@/components/ChatPicker";
import { Icon } from "@/components/Icon";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import { MORE_REACTIONS, QUICK_REACTIONS } from "@/lib/reactions";
import type { Message } from "@/realtime/protocol";

/** ส่งต่อได้สูงสุดกี่ห้องต่อครั้ง (ตรงกับ FORWARD_MAX_ROOMS ฝั่ง server) */
export const FORWARD_MAX = 5;

/** ส่งต่อได้ไหม: ข้อความที่ลบแล้ว/การ์ดสาย = ไม่ได้ · ตำแหน่ง = เฉพาะของตัวเอง */
export function canForward(m: Message, me: string): boolean {
  if (m.deleted_at || m.call || m.callLog || m.live || m.vid) return false;
  if (m.location && m.author_id !== me) return false;
  return true;
}

/** ตอบกลับ/กดอีโมจิได้ไหม (#207): ข้อความที่ลบแล้ว/การ์ดสาย = ไม่ได้ · server ตรวจซ้ำทุกครั้ง */
export const canReply = (m: Message) => !m.deleted_at && !m.call && !m.callLog && !m.vid;

export const LONG_PRESS_MS = 450;
/** #msg-reply: ปัดขวาเกินนี้ = ตอบกลับ · เริ่มใกล้ขอบซ้าย = ท่าย้อนกลับของเครื่อง ไม่ใช่ของเรา */
const SWIPE_REPLY_PX = 56;
const SWIPE_MAX_PX = 72;
const EDGE_PX = 28;

/** กดค้าง ~450 ms (ขยับเกิน 10 px = ยกเลิก ไม่ชนการเลื่อน) · ปล่อยนิ้วหลังกดค้างแล้วต้องไม่เปิดรูป/ลิงก์/เล่นเสียง */
export function useLongPress(open: (id: string) => void, onSwipe?: (id: string) => void) {
  const st = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false });
  // #msg-reply: ปัดฟองไปทางขวา (CSS touch-action: pan-y → แนวตั้งเป็นของการเลื่อนจอ เบราว์เซอร์ส่ง pointercancel มาเอง)
  const sw = useRef<{ on: boolean; ok: boolean; dx: number }>({ on: false, ok: false, dx: 0 });
  const settle = (el: HTMLElement) => {
    sw.current = { on: false, ok: false, dx: 0 };
    el.style.transform = "";
    el.classList.remove("swiping", "swipe-ready");
  };
  const clear = () => {
    if (st.current.timer) clearTimeout(st.current.timer);
    st.current.timer = null;
  };
  useEffect(() => clear, []);
  return (id: string, swipeable = false) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      // ปุ่มชื่อ/รูปผู้ส่งมีเมนูกดค้างของตัวเอง (#name-tap-dm)
      if ((e.target as HTMLElement).closest(".msg-author, .msg-avatar-btn, .name-menu")) return;
      clear();
      sw.current = { on: false, ok: swipeable && !!onSwipe && e.clientX >= EDGE_PX && !(e.target as HTMLElement).closest("input, audio, video, [role=slider]"), dx: 0 };
      st.current = { timer: null, x: e.clientX, y: e.clientY, fired: false };
      st.current.timer = setTimeout(() => {
        st.current.fired = true;
        st.current.timer = null;
        try {
          navigator.vibrate?.(12);
        } catch {}
        // click ที่ตามมาตอนยกนิ้ว ตกที่พื้นหลังของแผ่นที่เพิ่งเปิด (ไม่ใช่ที่ฟอง) → กลืนทั้งหน้า 1 ครั้ง
        // #msg-forward-fix1: กลืนเฉพาะ click ของนิ้วเดิม — ค้างไว้จนยกนิ้ว (กดค้างนานแค่ไหนแผ่นก็ไม่ปิดเอง)
        // แล้วรอ click อีกไม่เกิน 400 ms · มี pointerdown ใหม่ (แตะครั้งแรกบนแผ่น) = เลิกกลืนทันที
        let t: ReturnType<typeof setTimeout> | undefined;
        const swallow = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
          done();
        };
        const lifted = () => {
          clearTimeout(t);
          t = setTimeout(done, 400);
        };
        const done = () => {
          document.removeEventListener("click", swallow, true);
          document.removeEventListener("pointerup", lifted, true);
          document.removeEventListener("pointercancel", lifted, true);
          document.removeEventListener("pointerdown", done, true);
          clearTimeout(t);
          st.current.fired = false;
        };
        document.addEventListener("click", swallow, true);
        document.addEventListener("pointerup", lifted, true);
        document.addEventListener("pointercancel", lifted, true);
        document.addEventListener("pointerdown", done, true);
        open(id);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const dx = e.clientX - st.current.x;
      const dy = e.clientY - st.current.y;
      if (st.current.timer && Math.hypot(dx, dy) > 10) clear();
      const s = sw.current;
      if (!s.ok || st.current.fired || !e.isPrimary) return;
      if (!s.on) {
        if (Math.hypot(dx, dy) <= 10) return;
        if (dx < 1.5 * Math.abs(dy)) return void (s.ok = false); // ไม่ใช่ปัดขวาชัด ๆ = เลิกดูทั้งครั้งนี้
        s.on = true;
      }
      const el = e.currentTarget as HTMLElement;
      s.dx = Math.max(0, Math.min(SWIPE_MAX_PX, dx));
      el.style.transform = `translateX(${s.dx}px)`;
      el.classList.add("swiping");
      const ready = s.dx >= SWIPE_REPLY_PX;
      if (ready && !el.classList.contains("swipe-ready")) {
        try {
          navigator.vibrate?.(8);
        } catch {}
      }
      el.classList.toggle("swipe-ready", ready);
    },
    onPointerUp: (e: React.PointerEvent) => {
      clear();
      if (!sw.current.on) return;
      const go = sw.current.dx >= SWIPE_REPLY_PX;
      settle(e.currentTarget as HTMLElement);
      if (go) onSwipe?.(id);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      clear();
      if (sw.current.on) settle(e.currentTarget as HTMLElement);
    },
    // กันเมนูของเบราว์เซอร์/WebView (บันทึกรูป/เปิดลิงก์/เลือกข้อความ) · คลิกขวา (เมาส์) = เปิดแผ่น
    onContextMenu: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest(".msg-author, .msg-avatar-btn, .name-menu, .acts-sheet")) return;
      e.preventDefault();
      if (!st.current.fired) {
        clear();
        open(id);
      }
    },
  });
}

/** แผ่นล่างของข้อความ: แถวอีโมจิ · ตอบกลับ · ส่งต่อ · คัดลอก · แก้ไข · ลบ · รายงาน (สิทธิ์ตามเดิม) */
export function MsgSheet({
  u,
  m,
  me,
  room,
  canDelete,
  canRespond,
  pinned,
  onPin,
  starred,
  onStar,
  onReply,
  onReact,
  onClose,
  onForward,
  onEdit,
  onDelete,
  onNote,
}: {
  u: UI;
  m: Message;
  me: string;
  room: string;
  canDelete: boolean;
  /** ส่งข้อความในห้องนี้ได้ = ตอบกลับ/กดอีโมจิได้ (#207) */
  canRespond: boolean;
  /** #msg-pin-star: onPin ไม่มี = ไม่มีสิทธิ์ปักในห้องนี้ */
  pinned: boolean;
  onPin?: () => void;
  starred: boolean;
  onStar: () => void;
  onReply: () => void;
  /** null = เอาของตัวเองออก */
  onReact: (emoji: string | null) => void;
  onClose: () => void;
  onForward: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onNote: (text: string) => void;
}) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const mine = m.author_id === me;
  const expired = (m.files ?? []).some((f) => f.gone);
  const respond = canRespond && canReply(m);
  const [more, setMore] = useState(false);
  const mineEmoji = m.reactions?.me;
  // ของฉันอยู่นอกแถวแรก = โชว์แทนตัวสุดท้าย ให้เห็นและเอาออกได้ทันที
  const quick: string[] = mineEmoji && !(QUICK_REACTIONS as readonly string[]).includes(mineEmoji) ? [...QUICK_REACTIONS.slice(0, 5), mineEmoji] : [...QUICK_REACTIONS];
  const emojiBtn = (e: string) => (
    <button key={e} type="button" className="react-btn" aria-pressed={e === mineEmoji} onClick={() => onReact(e === mineEmoji ? null : e)}>
      {e}
    </button>
  );
  // เปิดด้วยคีย์บอร์ด/กดค้าง: โฟกัสเข้าแผ่น (Tab ต่อได้เลย) · ปิดแล้วกลับไปที่เดิม
  const panel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body || !document.activeElement) prev?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.fwd.sheet} onClick={onClose}>
      <div className="card stack sheet-panel acts-sheet" data-testid="msg-sheet" ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {respond && (
          <div role="group" aria-label={u.react.bar} data-testid="react-bar">
            <div className="react-bar">
              {quick.map(emojiBtn)}
              <button type="button" className="react-btn more" aria-label={u.react.more} aria-expanded={more} onClick={() => setMore((x) => !x)} data-testid="react-more">
                <Icon name="plus" size={22} />
              </button>
            </div>
            {more && (
              <div className="react-bar react-all" data-testid="react-all">
                {MORE_REACTIONS.map(emojiBtn)}
              </div>
            )}
          </div>
        )}
        {respond && (
          <button type="button" className="sheet-item" onClick={onReply} data-testid="sheet-reply">
            <Icon name="reply" size={20} /> {u.msgReply.reply}
          </button>
        )}
        {canForward(m, me) && (
          <button type="button" className="sheet-item" onClick={() => (expired ? (onClose(), onNote(u.fwd.expired)) : onForward())}>
            <Icon name="share" size={20} /> {u.fwd.forward}
          </button>
        )}
        {canReply(m) && (
          <button type="button" className="sheet-item" onClick={onStar} data-testid="sheet-star">
            <Icon name="star" size={20} className={starred ? "star-on" : undefined} /> {starred ? u.msgStar.unstar : u.msgStar.star}
          </button>
        )}
        {onPin && canReply(m) && (
          <button type="button" className="sheet-item" onClick={onPin} data-testid="sheet-pin">
            <Icon name={pinned ? "pin-off" : "pin"} size={20} /> {pinned ? u.msgPin.unpin : u.msgPin.pin}
          </button>
        )}
        {m.content && !m.contact && (
          <button
            type="button"
            className="sheet-item"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(m.content ?? "");
                onNote(u.fwd.copied);
              } catch {
                onNote(u.fwd.copyFailed);
              }
              onClose();
            }}
          >
            <Icon name="file-text" size={20} /> {u.fwd.copy}
          </button>
        )}
        {mine && m.content !== null && !m.contact && (
          <button type="button" className="sheet-item" onClick={onEdit}>
            <Icon name="square-pen" size={20} /> {u.edit}
          </button>
        )}
        {canDelete && (
          <button type="button" className="sheet-item danger" onClick={onDelete}>
            <Icon name="trash" size={20} /> {u.delete}
          </button>
        )}
        {!mine && (
          <div className="sheet-report">
            <ReportButton u={u} targetType="message" targetId={m.id} room={room} icon="shield" />
          </div>
        )}
        <button type="button" className="sheet-item" onClick={onClose}>
          {u.fwd.close}
        </button>
      </div>
    </div>
  );
}

export type Result = { room: string; ok: true; id: string } | { room: string; ok: false; error: string };

/** ส่งต่อ: เลือกห้อง (สูงสุด 5) → server คัดลอก/ส่ง · ห้องที่ล้มบอกชื่อ + ลองใหม่เฉพาะห้องนั้น (nonce เดิม = ไม่ส่งซ้ำ) */
export function ForwardSheet({
  u,
  from,
  id,
  title: heading,
  post,
  onClose,
  onDone,
}: {
  u: UI;
  from?: string;
  id?: string;
  /** #contact-card: ใช้แผ่นเดียวกันส่งคอนแทคจากหน้าโปรไฟล์ (หัวข้อ + ปลายทาง API ต่างกัน) */
  title?: string;
  post?: (to: { room: string; nonce: string }[]) => Promise<{ results: Result[] }>;
  onClose: () => void;
  onDone: (rooms: string[]) => void;
}) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const [chats, setChats] = useState<PickChat[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ room: string; error: string }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const nonces = useRef(new Map<string, string>());
  const done = useRef<string[]>([]);
  useEffect(() => {
    let gone = false;
    api<PickChat[]>("/chat/api/chats")
      .then((rows) => !gone && setChats(rows.map((c) => ({ room: c.room, kind: c.kind, title: c.title, subtitle: c.subtitle, avatar_url: c.avatar_url }))))
      .catch(() => !gone && setChats([]));
    return () => {
      gone = true;
    };
  }, []);
  const title = (room: string) => chats?.find((c) => c.room === room)?.title ?? room;
  const why = (code: string) => (u.fwd.errors as Record<string, string>)[code] ?? u.fwd.errors.generic;

  async function send(rooms: string[]) {
    if (!rooms.length) return;
    setBusy(true);
    setErr(null);
    try {
      const to = rooms.map((room) => {
        if (!nonces.current.has(room)) nonces.current.set(room, crypto.randomUUID());
        return { room, nonce: nonces.current.get(room)! };
      });
      const r = post ? await post(to) : await api<{ results: Result[] }>("/chat/api/forward", { method: "POST", body: JSON.stringify({ from, id, to }) });
      done.current.push(...r.results.filter((x) => x.ok).map((x) => x.room));
      const bad = r.results.flatMap((x) => (x.ok ? [] : [{ room: x.room, error: x.error }]));
      setFailed(bad);
      if (!bad.length) onDone(done.current);
    } catch (e) {
      setErr(why(e instanceof Error ? e.message : "generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={heading ?? u.fwd.title} onClick={onClose}>
      <div className="card stack sheet-panel fwd-sheet" data-testid="forward-sheet" onClick={(e) => e.stopPropagation()}>
        <strong>{heading ?? u.fwd.title}</strong>
        {failed.length > 0 ? (
          <>
            <ul className="fwd-failed" role="alert">
              {failed.map((f) => (
                <li key={f.room}>
                  <strong>{title(f.room)}</strong> · {why(f.error)}
                </li>
              ))}
            </ul>
            {done.current.length > 0 && <p className="help">{u.fwd.partly.replace("{n}", String(done.current.length))}</p>}
          </>
        ) : chats === null ? (
          <p className="help">{u.fwd.loading}</p>
        ) : chats.length === 0 ? (
          <p className="help">{u.shareNoChats}</p>
        ) : (
          <>
            <p className="help" style={{ margin: 0 }}>{u.fwd.pickMax.replace("{n}", String(FORWARD_MAX))} · {picked.length}/{FORWARD_MAX}</p>
            <ChatPicker chats={chats} value={picked} onChange={setPicked} max={FORWARD_MAX} label={u.fwd.title} searchLabel={u.shareSearch} name="fwd-room" />
          </>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>
            {u.cancel}
          </button>
          {failed.length > 0 ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => send(failed.map((f) => f.room))} data-testid="forward-retry">
              {busy ? u.fwd.sending : u.fwd.retry}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy || picked.length === 0} onClick={() => send(picked)} data-testid="forward-send">
              {busy ? u.fwd.sending : `${u.fwd.send}${picked.length ? ` (${picked.length})` : ""}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
