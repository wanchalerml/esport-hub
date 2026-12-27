"use client";
import { iconUrl } from "@/lib/icon-version";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/Avatar";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { findCallRoom } from "@/lib/call-presence";
import { shrinkImage } from "@/lib/image-shrink";
import { shareCard, type ShareParsed } from "@/lib/share";
import type { ChatRow } from "@/server/services/chats";

type Chat = Pick<ChatRow, "room" | "kind" | "title" | "subtitle" | "avatar_url">;
type Shot = { blob: Blob; url: string };

const INBOX = "arena-share-inbox";

/** ภาพที่ service worker เก็บไว้ (public/sw.js shareIn) · ไม่มี/ถูกล้าง = [] */
async function readInbox(id: string): Promise<Shot[]> {
  if (typeof caches === "undefined") return [];
  const c = await caches.open(INBOX);
  const out: Shot[] = [];
  for (const req of await c.keys()) {
    if (!new URL(req.url).pathname.startsWith(`/chat/__share/${id}/`)) continue;
    const blob = await (await c.match(req))?.blob();
    if (blob && blob.type.startsWith("image/")) out.push({ blob, url: URL.createObjectURL(blob) });
  }
  return out;
}

/** #arena-share-target: การ์ดตัวอย่าง + ข้อความ + เลือกเพื่อน/ห้อง 1 ที่ → ส่ง → เปิดห้องนั้น */
export function ShareClient({ u, share, chats, inbox = null, lost = false }: { u: UI; share: ShareParsed; chats: Chat[]; inbox?: string | null; lost?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(share.text);
  const [q, setQ] = useState("");
  const [room, setRoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(lost ? u.shareImgLost : null);
  // #android-share-fallback: ภาพหน้าจอจากเมนูแชร์ → ห้องที่กำลังโทร (เลือกให้เอง) → ขึ้นจอฝั่งรับในสาย
  const [shots, setShots] = useState<Shot[] | null>(inbox ? null : []);
  const [call, setCall] = useState<{ room: string; live: boolean } | null>(null);
  const [sentBack, setSentBack] = useState(false);
  useEffect(() => {
    if (!inbox) return;
    let gone = false;
    void readInbox(inbox)
      .catch(() => [])
      .then((list) => {
        if (gone) return list.forEach((x) => URL.revokeObjectURL(x.url));
        setShots(list);
        if (!list.length) setErr(u.shareImgLost);
      });
    void findCallRoom().then((c) => {
      if (gone || !c || !chats.some((x) => x.room === c.room)) return;
      setCall(c);
      setRoom((r) => r ?? c.room);
    });
    return () => {
      gone = true;
    };
  }, [inbox, chats, u.shareImgLost]);
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return k ? chats.filter((c) => `${c.title} ${c.subtitle ?? ""}`.toLowerCase().includes(k)) : chats;
  }, [q, chats]);

  const hasShots = !!shots?.length;
  if (!share.url && !inbox) {
    return (
      <div className="card stack" data-testid="share-blocked">
        <p className="err" role="alert">{lost ? u.shareImgLost : share.blocked ? u.shareBlocked : u.shareNoLink}</p>
      </div>
    );
  }
  const card = share.url ? shareCard(share.url) : null;

  async function upload(room: string, s: Shot): Promise<string> {
    const blob = await shrinkImage(new File([s.blob], "shot", { type: s.blob.type }));
    const res = await fetch(`/chat/api/upload?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { "Content-Type": blob.type, "x-csrf-token": csrfToken() },
      body: blob,
    });
    const r = (await res.json().catch(() => ({}))) as { key?: string };
    if (!res.ok || !r.key) throw new Error("upload_failed");
    return r.key;
  }

  async function send() {
    if (!room) return setErr(u.sharePick);
    setBusy(true);
    setErr(null);
    try {
      const content = [text.trim(), share.url].filter(Boolean).join("\n") || null;
      const attachments: string[] = [];
      for (const s of shots ?? []) attachments.push(await upload(room, s));
      await api(`/chat/api/rooms/${encodeURIComponent(room)}/messages`, { method: "POST", body: JSON.stringify({ content, attachments, nonce: crypto.randomUUID() }) });
      if (inbox) await caches.delete(INBOX).catch(() => false);
      // สายยังเปิดอยู่ในหน้าต่างอื่น = ไม่พาออกจากหน้านี้ไปเปิดห้องซ้อน (จะกลายเป็นหน้าต่างที่ 2) · กลับไปที่สายเอง
      if (call?.live && call.room === room) {
        setSentBack(true);
        setBusy(false);
        window.close();
        return;
      }
      router.replace(`/c/${encodeURIComponent(room)}`);
    } catch {
      setErr(u.shareFailed);
      setBusy(false);
    }
  }

  if (sentBack) {
    return (
      <div className="card stack" data-testid="share-sent-back">
        <p role="status">{u.shareSentBack}</p>
      </div>
    );
  }

  return (
    <div className="stack share">
      {hasShots && (
        <div className="share-shots" data-testid="share-shots" aria-label={u.shareImages}>
          {shots!.map((s) => (
            <img key={s.url} src={s.url} alt="" />
          ))}
        </div>
      )}
      {call && call.room === room && hasShots && (
        <p className="help" data-testid="share-to-call">
          {u.shareToCall}
        </p>
      )}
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
                <Avatar name={c.title} src={c.avatar_url} size={36} />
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
      <button type="button" className="btn btn-primary" disabled={busy || chats.length === 0 || (!!inbox && !hasShots && !share.url)} onClick={send} data-testid="share-send">
        {busy ? u.shareSending : u.shareSend}
      </button>
    </div>
  );
}
