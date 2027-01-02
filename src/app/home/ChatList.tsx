"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { compareChats } from "@/lib/chat-sort";
import { csrfToken } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { PinMark, PreviewLine } from "@/components/PreviewLine";
import { missedFrom, parsePreview, previewLabel } from "@/lib/chat-preview";
import { CallBackSheet } from "./CallBackSheet";
import { Pic3d } from "@/components/Pic3d";
import { IxzySmall } from "@/components/IxzyFace";
import { useBadge, useHub, useHubConnected } from "@/lib/use-hub";
import { canPreload } from "@/lib/local-store";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { withBase } from "@/lib/base-path";

/** ตอนว่าง (#esport-instant): เตรียม 5 ห้องบนสุดไว้ (หน้า + ข้อมูล) → แตะแล้วเปิดทันที · เฉพาะ Wi-Fi/ไม่ประหยัดดาต้า · ไม่ซ้ำภายใน 5 นาที */
let lastPreload = 0;
function usePreloadTop(rooms: string[], prefetch: (href: string) => void) {
  const key = rooms.slice(0, 5).join("|");
  useEffect(() => {
    if (!key || Date.now() - lastPreload < 5 * 60_000) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void };
    const run = () => {
      if (!canPreload() || document.visibilityState !== "visible") return;
      lastPreload = Date.now();
      const paths = key.split("|").map((r) => `/c/${encodeURIComponent(r)}`);
      for (const p of paths) prefetch(p);
      navigator.serviceWorker?.controller?.postMessage({ t: "warm", paths: paths.map(withBase) });
    };
    const id = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 10_000 }) : window.setTimeout(run, 4000);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(id) : clearTimeout(id));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

function when(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** #chat-pin: แผ่นเมนูของแถว (กดค้าง/คลิกขวา/⋯) — ปักหมุด/เลิกปักหมุด · เกิน 5 = บอก ไม่เด้งตัวเก่า */
function PinSheet({ u, row, onClose, onDone }: { u: UI; row: ChatRow; onClose: () => void; onDone: (pinnedAt: number | null) => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const pinned = row.pinned_at !== null;
  const go = async () => {
    setBusy(true);
    const r = await fetch("/chat/api/chats/pins", { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ room: row.room, pinned: !pinned }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) return onDone(pinned ? null : Date.now());
    setErr(((await r?.json().catch(() => null)) as { error?: string } | null)?.error === "pin_limit" ? u.pinLimit : u.error);
  };
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.chatOptions} onClick={onClose} data-testid="pin-sheet">
      <div className="card stack sheet-panel" onClick={(e) => e.stopPropagation()}>
        <strong className="pin-sheet-title">
          <Avatar name={row.title} size={32} src={row.avatar_url} /> <span>{row.title}</span>
        </strong>
        {err && (
          <p className="error" role="alert" data-testid="pin-error">
            {err}
          </p>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>
            {u.cancel}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={go} data-testid="pin-toggle">
            <Icon name={pinned ? "pin-off" : "pin"} size={20} /> {pinned ? u.unpinChat : u.pinChat}
          </button>
        </div>
      </div>
    </div>
  );
}

/** #typing-status: แสดง "กำลังพิมพ์…" ในรายการแชทนานเท่านี้หลังสัญญาณล่าสุด (ห้องส่งทุก ~4 วิ) */
const TYPING_SHOW_MS = 5000;

export function ChatList({ u, chats, active, refresh, fab = true }: { u: UI; chats: ChatRow[]; active?: string; refresh?: () => void; fab?: boolean }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  // realtime (#esport-realtime): ข้อความใหม่ขึ้นในรายการทันที (ลำดับ/ตัวอย่าง/ยังไม่อ่าน) ไม่ต้องรีเฟรช
  const [list, setList] = useState(chats);
  const [supportNew, setSupportNew] = useState(false);
  useEffect(() => setList(chats), [chats]);
  // #chat-pin: กดค้าง (มือถือ) / คลิกขวา / ปุ่ม ⋯ (คอม) → แผ่นเมนูปักหมุด
  const [sheet, setSheet] = useState<ChatRow | null>(null);
  // #tap-callback: แตะไอคอนสายที่ไม่ได้รับ → ถามก่อนโทรกลับ
  const [callRow, setCallRow] = useState<ChatRow | null>(null);
  const callMedia = callRow && missedFrom(callRow);
  const press = useRef<{ t: number; x: number; y: number; fired: boolean } | null>(null);
  const startPress = (c: ChatRow, e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const st = { t: 0, x: e.clientX, y: e.clientY, fired: false };
    st.t = window.setTimeout(() => {
      st.fired = true;
      navigator.vibrate?.(15);
      setSheet(c);
    }, 500);
    press.current = st;
  };
  const movePress = (e: React.PointerEvent) => {
    const st = press.current;
    if (st && !st.fired && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) {
      clearTimeout(st.t);
      press.current = null;
    }
  };
  const endPress = () => {
    const st = press.current;
    if (st && !st.fired) {
      clearTimeout(st.t);
      press.current = null;
    }
  };
  /** กดค้าง/คลิกขวา = แผ่นเมนู · ปล่อยหลังกดค้าง = ไม่นับเป็นแตะ (แถวและไอคอนโทรกลับใช้ร่วมกัน) */
  const pressProps = (c: ChatRow) => ({
    onPointerDown: (e: React.PointerEvent) => startPress(c, e),
    onPointerMove: movePress,
    onPointerUp: endPress,
    onPointerCancel: endPress,
    onClickCapture: (e: React.MouseEvent) => {
      if (press.current?.fired) {
        e.preventDefault();
        e.stopPropagation();
        press.current = null;
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      endPress();
      setSheet(c);
    },
  });
  const reload = () => (refresh ? refresh() : router.refresh());
  usePreloadTop(list.map((c) => c.room), (href) => router.prefetch(href, { kind: PrefetchKind.FULL }));
  // #typing-status: คนกำลังพิมพ์/อัดเสียงต่อห้อง (ชั่วคราว 5 วิ · ข้อความเข้า = ล้าง)
  const [typingIn, setTypingIn] = useState<Record<string, { user: string; name: string | null; kind?: "voice"; until: number }>>({});
  useEffect(() => {
    const live = Object.values(typingIn);
    if (!live.length) return;
    const next = Math.min(...live.map((x) => x.until)) - Date.now();
    const t = setTimeout(() => setTypingIn((cur) => Object.fromEntries(Object.entries(cur).filter(([, x]) => x.until > Date.now()))), Math.max(next, 50));
    return () => clearTimeout(t);
  }, [typingIn]);
  useHub((ev) => {
    if (ev.t === "rooms" || ev.t === "resync") return reload();
    if (ev.t === "typing") {
      setTypingIn((cur) => ({ ...cur, [ev.room]: { user: ev.user, name: ev.name, kind: ev.kind, until: Date.now() + TYPING_SHOW_MS } }));
      return;
    }
    if (ev.t === "chat") setTypingIn((cur) => (cur[ev.room]?.user === ev.author ? Object.fromEntries(Object.entries(cur).filter(([r]) => r !== ev.room)) : cur));
    if (ev.t === "chat") {
      setList((cur) => {
        const row = cur.find((c) => c.room === ev.room);
        if (!row) {
          queueMicrotask(reload); // ห้องใหม่ที่ยังไม่อยู่ในรายการ
          return cur;
        }
        const next = { ...row, last_at: ev.at, preview: ev.preview, preview_author: ev.authorName, preview_mine: ev.mine, unread: !ev.mine && ev.room !== active };
        return [next, ...cur.filter((c) => c.room !== ev.room)].sort(compareChats); // หมุดอยู่บนสุดเสมอ
      });
    }
    if (ev.t === "support" && ev.from === "admin") setSupportNew(true);
    if (ev.t === "read") setList((cur) => cur.map((c) => (c.room === ev.room ? { ...c, unread: false } : c)));
  });
  // สำรอง: realtime หลุด = ถามทุก 60 วิ + ตอนกลับมาที่แอป
  const live = useHubConnected();
  const badge = useBadge();
  useEffect(() => {
    if (live) return;
    const tick = () => document.visibilityState === "visible" && reload();
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  const term = q.trim().toLowerCase();
  const rows = term ? list.filter((c) => `${c.title} ${c.subtitle ?? ""} ${c.preview === null ? "" : previewLabel(parsePreview(c.preview), u, c.preview_mine)}`.toLowerCase().includes(term)) : list;
  return (
    <>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.chatSearch} aria-label={u.chatSearch} />
      {chats.length === 0 ? (
        <section className="card stack empty">
          <Pic3d name="tour-chat" width={180} />
          <strong>{u.noChatsTitle}</strong>
          <p className="help" style={{ margin: 0 }}>{u.noChatsBody}</p>
          <L href="/friends/add" className="btn btn-primary btn-hero"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
          <L href="/help" className="help ilabel"><Icon name="book-open" size={16} /> {u.guideLink}</L>
        </section>
      ) : (
        <section className="chatlist">
          {/* แชทแอดมิน AI ปักหมุดบนสุด (#esport-ai-admin) */}
          <L href="/support" className={active === "support" ? "chatrow pinned-ai on" : "chatrow pinned-ai"} data-testid="support-row">
            <IxzySmall />
            <span className="grow">
              <span className="line1">
                <strong className="title">{u.sup.title} <span className="ai-chip">AI</span></strong>
                <PinMark />
              </span>
              <span className="line2">
                <span className="preview">{u.sup.pinned}</span>
                {supportNew && <span className="dot" aria-label="unread" />}
              </span>
            </span>
          </L>
          {rows.length === 0 && <p className="help">{u.noMatches}</p>}
          {rows.map((c) => (
            <div key={c.room} className={c.pinned_at !== null ? "chatrow-wrap is-pinned" : "chatrow-wrap"} data-kind={c.kind}>
            <L
              href={`/c/${encodeURIComponent(c.room)}`}
              className={c.room === active ? "chatrow on" : "chatrow"}
              data-kind={c.kind}
              data-pinned={c.pinned_at !== null ? "1" : undefined}
              aria-current={c.room === active ? "page" : undefined}
              {...pressProps(c)}
            >
              <Avatar name={c.title} src={c.avatar_url} size={48} />
              <span className="grow">
                <span className="line1">
                  <strong className="title">
                    {c.kind === "channel" ? <Icon name="house" size={16} className="icon-inline" /> : c.kind === "group" ? <Icon name="users" size={16} className="icon-inline" /> : null}
                    {c.title}
                  </strong>
                  {c.pinned_at !== null && <PinMark />}
                  <span className={c.unread ? "time unread" : "time"}>{when(c.last_at)}</span>
                </span>
                <span className="line2">
                  {typingIn[c.room] ? (
                    <span className="preview typing-now" data-testid="row-typing">
                      {c.kind !== "dm" && typingIn[c.room].name ? `${typingIn[c.room].name} ` : ""}
                      {typingIn[c.room].kind === "voice" ? u.recordingVoice : u.typing}
                    </span>
                  ) : (
                    <span className="preview">
                      {c.subtitle && <>{c.subtitle} · </>}
                      {c.preview !== null && c.preview_author && c.kind !== "dm" ? `${c.preview_author}: ` : ""}
                      {c.preview !== null && <PreviewLine u={u} text={c.preview} mine={c.preview_mine} />}
                    </span>
                  )}
                  {badge.rooms[c.room] ? (
                    <span className="unread-count" aria-label={`${badge.rooms[c.room]} ${u.unreadMessages}`}>
                      {badge.rooms[c.room] > 99 ? "99+" : badge.rooms[c.room]}
                    </span>
                  ) : (
                    c.unread && <span className="dot" aria-label="unread" />
                  )}
                </span>
              </span>
            </L>
            {missedFrom(c) && !typingIn[c.room] && (
              <button type="button" className="chatrow-call" aria-label={u.callBackTo.replace("{name}", () => c.title)} title={u.callBack} {...pressProps(c)} onClick={() => setCallRow(c)} data-testid="chatrow-call" />
            )}
            <button type="button" className="chatrow-more" aria-label={`${u.chatOptions}: ${c.title}`} title={u.chatOptions} onClick={() => setSheet(c)} data-testid="chatrow-more">
              <Icon name="ellipsis" size={20} />
            </button>
            </div>
          ))}
        </section>
      )}
      {callRow && callMedia && <CallBackSheet u={u} row={callRow} media={callMedia} onClose={() => setCallRow(null)} />}
      {sheet && (
        <PinSheet
          u={u}
          row={sheet}
          onClose={() => setSheet(null)}
          onDone={(pinnedAt) => {
            setSheet(null);
            setList((cur) => cur.map((x) => (x.room === sheet.room ? { ...x, pinned_at: pinnedAt } : x)).sort(compareChats));
          }}
        />
      )}
      {fab && (
        <L href="/new" className={chats.length === 0 ? "fab quiet" : "fab"} aria-label={u.newChat} title={u.newChat}>
          <Icon name="square-pen" size={24} />
        </L>
      )}
    </>
  );
}
