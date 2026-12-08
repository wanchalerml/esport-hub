"use client";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

export function OpenDm({ userId, label, children }: { userId: string; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className="chatrow"
      style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid var(--line)", textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }}
      onClick={async () => {
        const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: userId }) });
        window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
      }}
    >
      {children}
      <span className="grow">{label}</span>
    </button>
  );
}
