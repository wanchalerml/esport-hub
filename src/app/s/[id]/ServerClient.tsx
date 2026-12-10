"use client";
import { useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import { L } from "@/components/L";
import { ReportButton } from "@/components/ReportButton";
import type { Dict } from "@/i18n/dict";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { GamePicker } from "@/components/GamePicker";
import { withBase } from "@/lib/base-path";

type Role = "owner" | "admin" | "member";
interface Props {
  u: UI;
  t: Dict;
  me: string;
  server: { id: string; name: string; description: string | null; country_zone: string; is_discoverable: boolean; member_count: number; my_role: Role | null; game_id: string | null };
  events: { id: string; title: string; kind: string; starts_at: number; ends_at: number | null }[];
  catalog: { id: string; name: string }[];
  channels: { id: string; name: string; topic: string | null; unread: boolean }[];
  members: { user_id: string; role: Role; nickname: string | null; username: string | null; display_name: string | null; avatar_url?: string | null }[];
  invites: { code: string; max_uses: number | null; uses: number; expires_at: number | null; revoked_at: number | null }[];
  zones: { code: string; name: string }[];
}

export function ServerClient({ u, t, me, server, channels, members, invites, zones, events, catalog }: Props) {
  const [gameId, setGameId] = useState<string[]>(server.game_id ? [server.game_id] : []);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const role = server.my_role;
  const admin = role === "owner" || role === "admin";
  const reload = () => window.location.reload();
  const run = (fn: () => Promise<unknown>) => async () => {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      const c = e instanceof Error ? e.message : "generic";
      setErr(u.safetyErrors[c] ?? t.errors[c as keyof Dict["errors"]] ?? `${u.error} (${c})`);
    }
  };

  if (!role) {
    return (
      <section className="card stack">
        <p style={{ margin: 0 }}>{server.description}</p>
        <p className="help">{server.member_count} {u.membersCount} · {server.country_zone.toUpperCase()}</p>
        <button
          className="btn btn-primary"
          onClick={run(async () => {
            await api(`/chat/api/servers/${server.id}/join`, { method: "POST" });
            reload();
          })}
        >
          {u.joinServer}
        </button>
        {err && <p className="err">{err}</p>}
        <ReportButton u={u} targetType="server" targetId={server.id} />
      </section>
    );
  }

  return (
    <>
      {err && <p className="err" role="alert">{err}</p>}
      {server.description && <p className="help" style={{ marginTop: 0 }}>{server.description}</p>}

      <h2 className="section-title">{u.channels}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {channels.map((c) => (
          <div key={c.id} className="row">
            <L href={`/c/${encodeURIComponent(`channel:${c.id}`)}`} className="grow" style={{ color: "inherit", textDecoration: "none" }}>
              <strong># {c.name}</strong>
              {c.topic && <span className="help"> · {c.topic}</span>}
            </L>
            {c.unread && <span className="dot" aria-label="unread" />}
            {admin && (
              <>
                <button
                  className="btn-sm"
                  onClick={run(async () => {
                    const name = prompt(u.channelName, c.name)?.trim();
                    if (!name) return;
                    await api(`/chat/api/channels/${c.id}`, { method: "PATCH", body: JSON.stringify({ name }) });
                    reload();
                  })}
                >
                  {u.rename}
                </button>
                {channels.length > 1 && (
                  <button
                    className="btn-sm danger"
                    onClick={run(async () => {
                      if (!confirm(u.confirmDelete)) return;
                      await api(`/chat/api/channels/${c.id}`, { method: "DELETE" });
                      reload();
                    })}
                  >
                    {u.delete}
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      </section>
      {admin && (
        <form
          className="inline"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
            void run(async () => {
              await api(`/chat/api/servers/${server.id}/channels`, { method: "POST", body: JSON.stringify({ name }) });
              reload();
            })();
          }}
        >
          <input name="name" required maxLength={32} pattern="\S{1,32}" placeholder={u.channelName} aria-label={u.newChannel} />
          <button className="btn-sm primary">{u.newChannel}</button>
        </form>
      )}

      {admin && (
        <>
          <h2 className="section-title">{u.invites}</h2>
          <section className="card stack">
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const maxUses = Number(f.get("max_uses")) || null;
                const hours = Number(f.get("hours")) || null;
                void run(async () => {
                  await api(`/chat/api/servers/${server.id}/invites`, { method: "POST", body: JSON.stringify({ max_uses: maxUses, expires_in_hours: hours }) });
                  reload();
                })();
              }}
            >
              <div className="inline">
                <input name="max_uses" type="number" min={1} placeholder={u.maxUses} aria-label={u.maxUses} />
                <input name="hours" type="number" min={1} placeholder={u.expiresHours} aria-label={u.expiresHours} />
              </div>
              <button className="btn-sm primary" data-guide="invite">{t.createInvite}</button>
            </form>
            {invites.map((i) => {
              const link = typeof window === "undefined" ? `/chat/invite/${i.code}` : `${location.origin}/chat/invite/${i.code}`;
              const dead = i.revoked_at || (i.expires_at && i.expires_at < Date.now()) || (i.max_uses && i.uses >= i.max_uses);
              return (
                <div key={i.code} className="row" style={{ opacity: dead ? 0.5 : 1 }}>
                  <span className="grow">
                    <code>{i.code}</code>
                    <br />
                    <span className="help">
                      {u.uses} {i.uses}
                      {i.max_uses ? `/${i.max_uses}` : ""}
                      {i.revoked_at ? ` · ${u.revoked}` : ""}
                      {i.expires_at ? ` · ${new Date(i.expires_at).toLocaleString()}` : ""}
                    </span>
                  </span>
                  {!dead && (
                    <>
                      <button
                        className="btn-sm"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(link).catch(() => {});
                          setCopied(i.code);
                        }}
                      >
                        {copied === i.code ? u.copied : u.copy}
                      </button>
                      <button
                        className="btn-sm danger"
                        onClick={run(async () => {
                          await api(`/chat/api/invites/${i.code}`, { method: "DELETE" });
                          reload();
                        })}
                      >
                        {u.revoke}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}

      <h2 className="section-title">{u.events}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {events.length === 0 && <p className="help">{u.noEvents}</p>}
        {events.map((e) => (
          <div key={e.id} className="row">
            <span className="badge">{e.kind === "tournament" ? u.eventTournament : u.eventEvent}</span>
            <span className="grow">
              <strong>{e.title}</strong>
              <br />
              <span className="help">
                {new Date(e.starts_at).toLocaleString()}
                {e.ends_at ? ` – ${new Date(e.ends_at).toLocaleString()}` : ""}
              </span>
            </span>
            {admin && (
              <button
                className="btn-sm danger"
                onClick={run(async () => {
                  await api(`/chat/api/events/${e.id}`, { method: "DELETE" });
                  reload();
                })}
              >
                {u.delete}
              </button>
            )}
          </div>
        ))}
      </section>
      {admin && (
        <details className="card" style={{ marginTop: 8 }}>
          <summary><strong>+ {u.addEvent}</strong></summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const ts = (k: string) => (f.get(k) ? new Date(String(f.get(k))).getTime() : null);
              void run(async () => {
                await api(`/chat/api/servers/${server.id}/events`, {
                  method: "POST",
                  body: JSON.stringify({ title: f.get("title"), kind: f.get("kind"), starts_at: ts("starts"), ends_at: ts("ends") }),
                });
                reload();
              })();
            }}
          >
            <input name="title" required minLength={2} maxLength={80} placeholder={u.eventTitle} aria-label={u.eventTitle} />
            <select name="kind" aria-label={u.eventKind} defaultValue="event">
              <option value="event">{u.eventEvent}</option>
              <option value="tournament">{u.eventTournament}</option>
            </select>
            <label>{u.eventStart}<input name="starts" type="datetime-local" required /></label>
            <label>{u.eventEnd}<input name="ends" type="datetime-local" /></label>
            <p className="help" style={{ margin: 0 }}>{u.eventNoFee}</p>
            <button className="btn-sm primary">{u.addEvent}</button>
          </form>
        </details>
      )}

      <h2 className="section-title">
        {u.members} ({members.length})
      </h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {members.map((m) => {
          const canKick = m.user_id !== me && ((role === "owner" && m.role !== "owner") || (role === "admin" && m.role === "member"));
          return (
            <div key={m.user_id} className="row">
              <Avatar name={m.nickname ?? nameOf(m)} src={m.avatar_url} seed={m.user_id} />
              <L href={`/u/${m.user_id}`} className="grow" style={{ color: "inherit", textDecoration: "none" }}>
                {m.nickname ?? nameOf(m)} {m.user_id === me && <span className="help">({u.you})</span>}
              </L>
              {m.role !== "member" && <span className="badge">{m.role}</span>}
              {role === "owner" && m.role !== "owner" && (
                <button
                  className="btn-sm"
                  onClick={run(async () => {
                    await api(`/chat/api/servers/${server.id}/members/${m.user_id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ role: m.role === "admin" ? "member" : "admin" }),
                    });
                    reload();
                  })}
                >
                  {m.role === "admin" ? u.makeMember : u.makeAdmin}
                </button>
              )}
              {canKick && (
                <>
                  <button
                    className="btn-sm"
                    onClick={run(async () => {
                      await api(`/chat/api/servers/${server.id}/timeouts/${m.user_id}`, { method: "PUT", body: JSON.stringify({ minutes: 10 }) });
                      reload();
                    })}
                  >
                    {u.timeout10}
                  </button>
                  <button
                    className="btn-sm danger"
                    onClick={run(async () => {
                      const reason = prompt(`${u.ban}: ${u.reason}`) ?? "";
                      if (!confirm(`${u.ban}?`)) return;
                      await api(`/chat/api/servers/${server.id}/bans/${m.user_id}`, { method: "PUT", body: JSON.stringify({ reason }) });
                      reload();
                    })}
                  >
                    {u.ban}
                  </button>
                </>
              )}
              {canKick && (
                <button
                  className="btn-sm danger"
                  onClick={run(async () => {
                    if (!confirm(`${u.kick}?`)) return;
                    await api(`/chat/api/servers/${server.id}/members/${m.user_id}`, { method: "DELETE" });
                    reload();
                  })}
                >
                  {u.kick}
                </button>
              )}
            </div>
          );
        })}
      </section>

      {admin && (
        <details className="card" style={{ marginTop: 12 }}>
          <summary><strong>{u.serverSettings}</strong></summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run(async () => {
                await api(`/chat/api/servers/${server.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    name: f.get("name"),
                    description: String(f.get("description") ?? "") || null,
                    country_zone: f.get("zone"),
                    is_discoverable: f.get("disc") === "on",
                    game_id: String(f.get("game") ?? "") || null,
                  }),
                });
                reload();
              })();
            }}
          >
            <label>{t.serverName}<input name="name" defaultValue={server.name} required minLength={2} maxLength={60} /></label>
            <label>{u.description}<input name="description" defaultValue={server.description ?? ""} maxLength={500} /></label>
            <label>
              {u.zone}
              <select name="zone" defaultValue={server.country_zone}>
                {zones.map((z) => <option key={z.code} value={z.code}>{z.name}</option>)}
              </select>
            </label>
            <div>
              <strong style={{ fontSize: 14 }}>{u.game}</strong>
              <input type="hidden" name="game" value={gameId[0] ?? ""} />
              <div style={{ marginTop: 6 }}>
                <GamePicker
                  u={u}
                  zone={server.country_zone}
                  value={gameId}
                  names={Object.fromEntries(catalog.map((g) => [g.id, g.name]))}
                  max={1}
                  label={u.pickGame}
                  emptyText={u.noGame}
                  onChange={setGameId}
                />
              </div>
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
              <input type="checkbox" name="disc" defaultChecked={server.is_discoverable} style={{ width: "auto", minHeight: 0, margin: 0 }} /> {t.showInDiscover}
            </label>
            <button className="btn-sm primary">{u.save}</button>
          </form>
        </details>
      )}

      <div className="stack" style={{ marginTop: 16 }}>
        {role !== "owner" && (
          <button
            className="btn"
            onClick={run(async () => {
              if (!confirm(`${u.leaveServer}?`)) return;
              await api(`/chat/api/servers/${server.id}/leave`, { method: "POST" });
              window.location.href = withBase("/servers");
            })}
          >
            {u.leaveServer}
          </button>
        )}
        {role === "owner" && (
          <button
            className="btn"
            style={{ color: "var(--danger)" }}
            onClick={run(async () => {
              if (!confirm(u.confirmDelete)) return;
              await api(`/chat/api/servers/${server.id}`, { method: "DELETE" });
              window.location.href = withBase("/servers");
            })}
          >
            {u.deleteServer}
          </button>
        )}
        {role !== "owner" && <ReportButton u={u} targetType="server" targetId={server.id} />}
      </div>
    </>
  );
}
