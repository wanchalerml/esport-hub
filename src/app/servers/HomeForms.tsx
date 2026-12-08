"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

/** สร้างเซิร์ฟเวอร์ / เข้าด้วยโค้ดเชิญ */
export function HomeForms({ t, zone }: { t: Dict; zone: string }) {
  const [err, setErr] = useState<string | null>(null);
  const msg = (e: unknown) => {
    const c = e instanceof Error ? e.message : "generic";
    setErr(t.errors[c as keyof Dict["errors"]] ?? `${t.errors.generic} (${c})`);
  };
  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      <details className="card" style={{ marginTop: 12 }}>
        <summary data-guide="create-server"><strong>{t.createServer}</strong></summary>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            try {
              const r = await api<{ id: string }>("/chat/api/servers", {
                method: "POST",
                body: JSON.stringify({ name: f.get("name"), country_zone: zone, is_discoverable: f.get("disc") === "on" }),
              });
              window.location.href = withBase(`/s/${r.id}`);
            } catch (x) {
              msg(x);
            }
          }}
        >
          <label>{t.serverName}<input name="name" required minLength={2} maxLength={60} /></label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
            <input type="checkbox" name="disc" style={{ width: "auto", minHeight: 0, margin: 0 }} /> {t.showInDiscover}
          </label>
          <button className="btn btn-primary">{t.createServer}</button>
        </form>
      </details>
      <details className="card">
        <summary><strong>{t.joinByCode}</strong></summary>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const raw = String(new FormData(e.currentTarget).get("code") ?? "").trim();
            const code = raw.split("/invite/").pop() ?? raw;
            try {
              const r = await api<{ id: string }>(`/chat/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" });
              window.location.href = withBase(`/s/${r.id}`);
            } catch (x) {
              msg(x);
            }
          }}
        >
          <label>{t.inviteCode}<input name="code" required placeholder="a1b2c3d4e5f6" /></label>
          <button className="btn">{t.join}</button>
        </form>
      </details>
    </>
  );
}
