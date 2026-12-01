"use client";
import { useState } from "react";
import { api } from "@/lib/api";

export function JoinButton({ code, serverId, already, label, errorText }: { code: string; serverId: string; already: boolean; label: string; errorText: string }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        className="btn btn-primary"
        onClick={async () => {
          if (already) return void (window.location.href = `/s/${serverId}`);
          try {
            const r = await api<{ id: string }>(`/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" });
            window.location.href = `/s/${r.id}`;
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
