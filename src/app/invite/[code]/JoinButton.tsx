"use client";
import { chatGo } from "@/lib/chat-go";
import { useState } from "react";
import { api } from "@/lib/api";

export function JoinButton({ code, serverId, already, label, errorText }: { code: string; serverId: string; already: boolean; label: string; errorText: string }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        className="btn btn-primary btn-hero"
        onClick={async () => {
          if (already) return void (chatGo(`/s/${serverId}`));
          try {
            const r = await api<{ id: string }>(`/chat/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" });
            chatGo(`/s/${r.id}`);
          } catch (e) {
            setErr(`${errorText} (${e instanceof Error ? e.message : ""})`);
          }
        }}
      >
        {label}
      </button>
      {err && <p className="err">{err}</p>}
    </>
  );
}
