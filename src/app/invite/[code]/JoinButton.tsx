"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

export function JoinButton({ code, serverId, already, label, errorText }: { code: string; serverId: string; already: boolean; label: string; errorText: string }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        className="btn btn-primary"
        onClick={async () => {
          if (already) return void (window.location.href = withBase(`/s/${serverId}`));
          try {
            const r = await api<{ id: string }>(`/chat/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" });
            window.location.href = withBase(`/s/${r.id}`);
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
