"use client";
import { useState } from "react";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

export function ProfileActions({ u, userId, iBlocked, friend, requestId }: { u: UI; userId: string; iBlocked: boolean; friend: string | null; requestId: string | null }) {
  const [err, setErr] = useState<string | null>(null);
  const [rel, setRel] = useState(friend);
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {/* เพื่อน (#esport-friends): ส่งคำขอ/รับ/ยกเลิก/เลิกเพื่อน */}
      {(rel === "can_request" || rel === "pending_in") && (
        <button
          className="btn btn-primary"
          onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify({ user_id: userId }) });
              if (r.threadId) window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`);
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
      {rel === "friends" && <p className="help" style={{ margin: 0 }}>✓ {u.isFriend}</p>}
      {!iBlocked && (
        <button
          className="btn btn-primary"
          onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: userId }) });
              window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
            } catch (e) {
              setErr(e instanceof Error && e.message === "dm_not_allowed" ? u.dmNotAllowed : u.error);
            }
          }}
        >
          {u.sendDm}
        </button>
      )}
      {err && <p className="err">{err}</p>}
      <button
        className="btn"
        onClick={async () => {
          await api(`/chat/api/blocks/${userId}`, { method: iBlocked ? "DELETE" : "PUT" });
          window.location.reload();
        }}
      >
        {iBlocked ? u.unblock : u.block}
      </button>
      {rel === "friends" && (
        <button className="btn" onClick={async () => confirm(`${u.unfriend}?`) && (await api(`/chat/api/friends/${userId}`, { method: "DELETE" }), setRel("can_request"))}>
          {u.unfriend}
        </button>
      )}
      <ReportButton u={u} targetType="user" targetId={userId} />
    </div>
  );
}
