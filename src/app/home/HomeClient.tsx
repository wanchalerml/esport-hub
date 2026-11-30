"use client";
import Link from "next/link";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";

type Server = { id: string; name: string; role: string; channels: { id: string; name: string; unread: boolean }[] };
type Props = { t: Dict; zone: string; servers: Server[]; discover: { id: string; name: string; members: number }[] };

export function HomeClient({ t, zone, servers, discover }: Props) {
  const [err, setErr] = useState<string | null>(null);
  const [invite, setInvite] = useState<Record<string, string>>({});
  const reload = () => window.location.reload();
  const run = (fn: () => Promise<unknown>) => async () => {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "generic");
    }
  };

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(async () => {
      await api("/api/servers", { method: "POST", body: JSON.stringify({ name: f.get("name"), country_zone: zone, is_discoverable: f.get("disc") === "on" }) });
      reload();
    })();
  }
  async function joinCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").trim();
    await run(async () => {
      await api(`/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" });
      reload();
    })();
  }

  return (
    <>
      {err && <p className="err" role="alert">{t.errors[err as keyof Dict["errors"]] ?? `${t.errors.generic} (${err})`}</p>}
      <section className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{t.myServers}</h2>
        {servers.length === 0 && <p className="help">{t.noServers}</p>}
        {servers.map((s) => (
          <div key={s.id} className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
            <strong>{s.name} <span className="pill">{s.role}</span></strong>
            {s.channels.map((c) => (
              <Link key={c.id} href={`/c/${encodeURIComponent(`channel:${c.id}`)}`}>
                # {c.name} {c.unread ? "•" : ""}
              </Link>
            ))}
            {s.role !== "member" && (
              <div>
                <button
                  className="btn"
                  onClick={run(async () => {
                    const r = await api<{ code: string }>(`/api/servers/${s.id}/invites`, { method: "POST", body: "{}" });
                    setInvite((x) => ({ ...x, [s.id]: r.code }));
                  })}
                >
                  {t.createInvite}
                </button>
                {invite[s.id] && <p className="help">{t.inviteCode}: <code>{invite[s.id]}</code></p>}
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{t.createServer}</h2>
        <form onSubmit={create} className="stack">
          <label>{t.serverName}<input name="name" required minLength={2} maxLength={60} /></label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
            <input type="checkbox" name="disc" style={{ width: "auto", minHeight: 0, margin: 0 }} /> {t.showInDiscover}
          </label>
          <button className="btn btn-primary">{t.createServer}</button>
        </form>
      </section>
      <section className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{t.joinByCode}</h2>
        <form onSubmit={joinCode} className="stack">
          <label>{t.inviteCode}<input name="code" required /></label>
          <button className="btn">{t.join}</button>
        </form>
      </section>
      <section className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{t.discover}</h2>
        {discover.length === 0 && <p className="help">—</p>}
        {discover.map((s) => (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span>{s.name} <span className="help">({s.members})</span></span>
            <button
              className="btn"
              style={{ width: "auto", padding: "0 14px" }}
              onClick={run(async () => {
                await api(`/api/servers/${s.id}/join`, { method: "POST" });
                reload();
              })}
            >
              {t.join}
            </button>
          </div>
        ))}
      </section>
      <section style={{ marginTop: 16 }}>
        <button
          className="btn"
          onClick={run(async () => {
            await api("/api/auth/logout", { method: "POST" });
            window.location.href = "/";
          })}
        >
          {t.logout}
        </button>
      </section>
    </>
  );
}
