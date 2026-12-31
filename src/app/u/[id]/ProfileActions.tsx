"use client";
import { chatGo, chatReload } from "@/lib/chat-go";
import { useState } from "react";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { IconTile } from "@/components/IconTile";
import { ForwardSheet, type Result } from "@/app/c/[room]/MsgSheet";

export function ProfileActions({
  u,
  userId,
  iBlocked,
  friend,
  requestId,
  contactShareable,
}: {
  u: UI;
  userId: string;
  iBlocked: boolean;
  friend: string | null;
  requestId: string | null;
  contactShareable: boolean;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [rel, setRel] = useState(friend);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {/* เพื่อน (#esport-friends): ส่งคำขอ/รับ/ยกเลิก/เลิกเพื่อน */}
      {(rel === "can_request" || rel === "pending_in") && (
        <button
          className="btn btn-primary btn-hero"
          onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify({ user_id: userId }) });
              if (r.threadId) chatGo(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`);
              else setRel("pending_out");
            } catch (e) {
              setErr(u.friendErrors[e instanceof Error ? e.message : ""] ?? u.error);
            }
          }}
        >
          {rel === "pending_in" ? u.friendAccept : <><Icon name="user-plus" size={20} /> {u.addFriend}</>}
        </button>
      )}
      {rel === "pending_out" && (
        <div className="inline" style={{ gap: 8 }}>
          <span className="help grow">{u.requestSent}</span>
          {requestId && <button className="btn-sm" onClick={async () => (await api(`/chat/api/friends/requests/${requestId}/cancel`, { method: "POST" }), setRel("can_request"))}>{u.friendCancel}</button>}
        </div>
      )}
      {rel === "friends" && <p className="friend-chip"><Icon name="check" size={16} /> {u.isFriend}</p>}
      {!iBlocked && (
        <button
          className={rel === "can_request" || rel === "pending_in" ? "btn btn-primary" : "btn btn-primary btn-hero"}
          onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: userId }) });
              chatGo(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
            } catch (e) {
              setErr(e instanceof Error && e.message === "dm_not_allowed" ? u.dmNotAllowed : u.error);
            }
          }}
        >
          <Icon name="message-circle" size={20} /> {u.sendDm}
        </button>
      )}
      {sharing && (
        <ForwardSheet
          u={u}
          title={u.contact.shareTo}
          post={(to) => api<{ results: Result[] }>("/chat/api/contacts/share", { method: "POST", body: JSON.stringify({ contact_id: userId, to }) })}
          onClose={() => setSharing(false)}
          onDone={() => (setSharing(false), setShared(true))}
        />
      )}
      {err && <p className="err">{err}</p>}
      <div className="act-list">
        {/* #contact-card: แชร์การ์ดโปรไฟล์ของเพื่อน (ส่งไม่ได้ = ปุ่มจาง + "ให้เขาส่งคอนแทคเอง" ไม่บอกเหตุผล) */}
        {rel === "friends" && (
          <button
            type="button"
            className="btn"
            data-testid="share-contact"
            aria-disabled={!contactShareable}
            onClick={() => (contactShareable ? setSharing(true) : setErr(u.contact.askThem))}
          >
            <IconTile name="share" tone="blue" /> {u.contact.share}
          </button>
        )}
        <button
          className="btn"
          onClick={async () => {
            await api(`/chat/api/blocks/${userId}`, { method: iBlocked ? "DELETE" : "PUT" });
            chatReload();
          }}
        >
          <IconTile name="lock" tone="orange" /> {iBlocked ? u.unblock : u.block}
        </button>
        {rel === "friends" && (
          <button className="btn" onClick={async () => confirm(`${u.unfriend}?`) && (await api(`/chat/api/friends/${userId}`, { method: "DELETE" }), setRel("can_request"))}>
            <IconTile name="x" tone="pink" /> {u.unfriend}
          </button>
        )}
      </div>
      {rel === "friends" && !contactShareable && <p className="help" style={{ margin: 0 }}>{u.contact.askThem}</p>}
      {rel === "friends" && shared && <p className="help" role="status" style={{ margin: 0 }}>{u.contact.sent}</p>}
      <ReportButton u={u} targetType="user" targetId={userId} icon="circle-alert" />
    </div>
  );
}
