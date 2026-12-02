"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { Icon } from "@/components/Icon";
import { useBadge, useHub, useHubConnected } from "@/lib/use-hub";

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
  useEffect(() => setList(chats), [chats]);
  const reload = () => (refresh ? refresh() : router.refresh());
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
          {rows.length === 0 && <p className="help">{u.noMatches}</p>}
          {rows.map((c) => (
            <L key={c.room} href={`/c/${encodeURIComponent(c.room)}`} className={c.room === active ? "chatrow on" : "chatrow"} aria-current={c.room === active ? "page" : undefined}>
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
