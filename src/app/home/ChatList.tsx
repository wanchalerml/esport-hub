"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { Icon } from "@/components/Icon";
import { RobotHead } from "@/components/RobotAvatar";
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

export function ChatList({ u, chats, active, refresh, fab = true }: { u: UI; chats: ChatRow[]; active?: string; refresh?: () => void; fab?: boolean }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  // realtime (#esport-realtime): ข้อความใหม่ขึ้นในรายการทันที (ลำดับ/ตัวอย่าง/ยังไม่อ่าน) ไม่ต้องรีเฟรช
  const [list, setList] = useState(chats);
  const [supportNew, setSupportNew] = useState(false);
  useEffect(() => setList(chats), [chats]);
  const reload = () => (refresh ? refresh() : router.refresh());
  usePreloadTop(list.map((c) => c.room), (href) => router.prefetch(href, { kind: PrefetchKind.FULL }));
  useHub((ev) => {
    if (ev.t === "rooms" || ev.t === "resync") return reload();
    if (ev.t === "chat") {
      setList((cur) => {
        const row = cur.find((c) => c.room === ev.room);
        if (!row) {
          queueMicrotask(reload); // ห้องใหม่ที่ยังไม่อยู่ในรายการ
          return cur;
        }
        const next = { ...row, last_at: ev.at, preview: ev.preview, preview_author: ev.authorName, unread: !ev.mine && ev.room !== active };
        return [next, ...cur.filter((c) => c.room !== ev.room)];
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
  const rows = term ? list.filter((c) => `${c.title} ${c.subtitle ?? ""} ${c.preview ?? ""}`.toLowerCase().includes(term)) : list;
  return (
    <>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.chatSearch} aria-label={u.chatSearch} />
      {chats.length === 0 ? (
        <section className="card stack empty">
          <strong>{u.noChatsTitle}</strong>
          <p className="help" style={{ margin: 0 }}>{u.noChatsBody}</p>
          <L href="/friends/add" className="btn btn-primary"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
          <L href="/help" className="help ilabel"><Icon name="book-open" size={16} /> {u.guideLink}</L>
        </section>
      ) : (
        <section className="chatlist">
          {/* แชทแอดมิน AI ปักหมุดบนสุด (#esport-ai-admin) */}
          <L href="/support" className={active === "support" ? "chatrow pinned-ai on" : "chatrow pinned-ai"} data-testid="support-row">
            <RobotHead size={44} />
            <span className="grow">
              <span className="line1">
                <strong className="title">{u.sup.title} <span className="ai-chip">AI</span></strong>
                <Icon name="pin" size={14} className="icon-inline" />
              </span>
              <span className="line2">
                <span className="preview">{u.sup.pinned}</span>
                {supportNew && <span className="dot" aria-label="unread" />}
              </span>
            </span>
          </L>
          {rows.length === 0 && <p className="help">{u.noMatches}</p>}
          {rows.map((c) => (
            <L key={c.room} href={`/c/${encodeURIComponent(c.room)}`} className={c.room === active ? "chatrow on" : "chatrow"} data-kind={c.kind} aria-current={c.room === active ? "page" : undefined}>
              <Avatar name={c.title} />
              <span className="grow">
                <span className="line1">
                  <strong className="title">
                    {c.kind === "channel" ? <Icon name="house" size={16} className="icon-inline" /> : c.kind === "group" ? <Icon name="users" size={16} className="icon-inline" /> : null}
                    {c.title}
                  </strong>
                  <span className={c.unread ? "time unread" : "time"}>{when(c.last_at)}</span>
                </span>
                <span className="line2">
                  <span className="preview">
                    {c.subtitle && <>{c.subtitle} · </>}
                    {c.preview !== null && c.preview_author && c.kind !== "dm" ? `${c.preview_author}: ` : ""}
                    {c.preview ?? ""}
                  </span>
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
          ))}
        </section>
      )}
      {fab && (
        <L href="/new" className="fab" aria-label={u.newChat} title={u.newChat}>
          <Icon name="square-pen" size={24} />
        </L>
      )}
    </>
  );
}
