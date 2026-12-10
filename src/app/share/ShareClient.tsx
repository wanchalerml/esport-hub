"use client";
import { iconUrl } from "@/lib/icon-version";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { shareCard, type ShareParsed } from "@/lib/share";
import type { ChatRow } from "@/server/services/chats";

type Chat = Pick<ChatRow, "room" | "kind" | "title" | "subtitle" | "avatar_url" | "seed">;

/** #arena-share-target: การ์ดตัวอย่าง + ข้อความ + เลือกเพื่อน/ห้อง 1 ที่ → ส่ง → เปิดห้องนั้น */
export function ShareClient({ u, share, chats }: { u: UI; share: ShareParsed; chats: Chat[] }) {
  const router = useRouter();
  const [text, setText] = useState(share.text);
  const [q, setQ] = useState("");
  const [room, setRoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? chats.filter((c) => `${c.title} ${c.subtitle ?? ""}`.toLowerCase().includes(k)) : chats;
  }, [q, chats]);

  if (!share.url) {
    return (
      <div className="card stack" data-testid="share-blocked">
        <p className="err" role="alert">{share.blocked ? u.shareBlocked : u.shareNoLink}</p>
      </div>
    );
  }
  const card = shareCard(share.url);

  async function send() {
    if (!room) return setErr(u.sharePick);
    setBusy(true);
    setErr(null);
    try {
      const content = text.trim() ? `${text.trim()}\n${share.url}` : share.url!;
      await api(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", body: JSON.stringify({ content, nonce: crypto.randomUUID() }) });
      router.replace(`/c/${encodeURIComponent(room)}`);
    } catch {
      setErr(u.shareFailed);
      setBusy(false);
    }
  }

  return (
    <div className="stack share">
      {card && (
        <div className="link-card" data-testid="share-card">
          <img src={iconUrl("/chat/icons/icon-48.png")} alt="" width={36} height={36} />
          <div className="link-card-body">
            <strong>{card.site}</strong>
            <span className="help">{card.label}</span>
          </div>
        </div>
      )}
      <label>
        {u.shareMessage}
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} rows={2} />
      </label>
      <div className="section-title">{u.shareTo}</div>
      {chats.length === 0 ? (
        <p className="help">{u.shareNoChats}</p>
      ) : (
        <>
          <input type="search" className="search" placeholder={u.shareSearch} aria-label={u.shareSearch} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="list share-list" role="radiogroup" aria-label={u.shareTo}>
            {list.map((c) => (
              <label key={c.room} className="row share-row" data-room={c.room}>
                <input type="radio" name="share-room" value={c.room} checked={room === c.room} onChange={() => setRoom(c.room)} />
                <Avatar name={c.title} size={36} src={c.avatar_url} seed={c.seed} />
                <span className="grow">
                  {c.title}
                  {c.subtitle && <span className="help"> · {c.subtitle}</span>}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button type="button" className="btn btn-primary" disabled={busy || chats.length === 0} onClick={send} data-testid="share-send">
        {busy ? u.shareSending : u.shareSend}
      </button>
    </div>
  );
}
