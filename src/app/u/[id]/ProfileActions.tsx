"use client";
import { useState } from "react";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

export function ProfileActions({ u, userId, iBlocked }: { u: UI; userId: string; iBlocked: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {!iBlocked && (
        <button
          className="btn btn-primary"
          onClick={async () => {
            setErr(null);
            try {
              const r = await api<{ id: string }>("/api/dms", { method: "POST", body: JSON.stringify({ user_id: userId }) });
              window.location.href = `/c/${encodeURIComponent(`dm:${r.id}`)}`;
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
          await api(`/api/blocks/${userId}`, { method: iBlocked ? "DELETE" : "PUT" });
          window.location.reload();
        }}
      >
        {iBlocked ? u.unblock : u.block}
      </button>
      <ReportButton u={u} targetType="user" targetId={userId} />
    </div>
  );
}
