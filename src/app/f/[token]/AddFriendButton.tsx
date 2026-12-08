"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

export function AddFriendButton({ u, token, relation }: { u: UI; token: string; relation: string }) {
  const [state, setState] = useState(relation);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null);
    try {
      const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify({ token }) });
      if (r.threadId) window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`);
      else setState("pending_out");
    } catch (e) {
      setErr(u.friendErrors[e instanceof Error ? e.message : ""] ?? u.error);
    }
  };
  return (
    <>
      {state === "pending_out" ? (
        <p role="status" className="help">{u.requestSent}</p>
      ) : (
        <button className="btn btn-primary" onClick={go}>
          {state === "friends" ? u.openChat : state === "pending_in" ? u.friendAccept : <><Icon name="user-plus" size={20} /> {u.addFriend}</>}
        </button>
      )}
      {err && <p className="err">{err}</p>}
    </>
  );
}
