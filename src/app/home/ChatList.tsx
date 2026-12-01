"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import type { ChatRow } from "@/server/services/chats";
import { Icon } from "@/components/Icon";

function when(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

export function ChatList({ u, chats, active, refresh, fab = true }: { u: UI; chats: ChatRow[]; active?: string; refresh?: () => void; fab?: boolean }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  // ข้อความล่าสุดเขียน D1 แบบหน่วงรวบ (≤ 15 วิ) → รีเฟรชรายการทุก 20 วิขณะเปิดหน้าอยู่ + ตอนกลับมาที่แอป
  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && (refresh ? refresh() : router.refresh());
    const t = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, refresh]);
  const term = q.trim().toLowerCase();
  const rows = term ? chats.filter((c) => `${c.title} ${c.subtitle ?? ""} ${c.preview ?? ""}`.toLowerCase().includes(term)) : chats;
  return (
    <>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.chatSearch} aria-label={u.chatSearch} />
      {chats.length === 0 ? (
        <section className="card stack empty">
          <strong>{u.noChatsTitle}</strong>
          <p className="help" style={{ margin: 0 }}>{u.noChatsBody}</p>
          <L href="/friends" className="btn btn-primary"><Icon name="user-plus" size={20} /> {u.addFriend}</L>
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
                  {c.unread && <span className="dot" aria-label="unread" />}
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
