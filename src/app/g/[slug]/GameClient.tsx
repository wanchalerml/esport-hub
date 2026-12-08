"use client";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import type { LfgPost } from "@/server/services/lfg";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

interface Props {
  u: UI;
  me: string;
  teen: boolean;
  slug: string;
  gameId: string;
  zone: string;
  hasGroups: boolean;
  lfg: LfgPost[];
}

export function GameClient({ u, me, teen, slug, gameId, zone, hasGroups, lfg }: Props) {
  const [err, setErr] = useState<string | null>(null);
  const fail = (e: unknown) => {
    const c = e instanceof Error ? e.message : "error";
    setErr(c === "dm_not_allowed" ? u.dmNotAllowed : `${u.error} (${c})`);
  };
  const goDm = (id: string) => (window.location.href = withBase(`/c/${encodeURIComponent(`dm:${id}`)}`));
  return (
    <>
      {hasGroups && (
        <button
          className="btn btn-primary"
          style={{ marginTop: 8 }}
          onClick={async () => {
            try {
              const r = await api<{ id: string }>(`/chat/api/games/${slug}/join-group`, { method: "POST", body: JSON.stringify({ zone }) });
              window.location.href = withBase(`/s/${r.id}`);
            } catch (e) {
              fail(e);
            }
          }}
        >
          {u.joinGameGroup}
        </button>
      )}
      {err && <p className="err" role="alert">{err}</p>}

      <h2 className="section-title">{u.lfgTitle}</h2>
      {teen && <p className="help" style={{ marginTop: 0 }}>{u.lfgTeenNote}</p>}
      <details className="card">
        <summary data-guide="lfg"><strong>+ {u.lfgNew}</strong></summary>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            try {
              await api("/chat/api/lfg", {
                method: "POST",
                body: JSON.stringify({
                  game_id: gameId,
                  zone,
                  rank: f.get("rank") || null,
                  language: f.get("language") || null,
                  play_time: f.get("play_time") || null,
                  note: f.get("note") || null,
                  slots: Number(f.get("slots")) || 1,
                  expires_hours: Number(f.get("hours")) || 24,
                }),
              });
              window.location.reload();
            } catch (x) {
              fail(x);
            }
          }}
        >
          <div className="inline">
            <input name="rank" maxLength={30} placeholder={u.lfgRank} aria-label={u.lfgRank} />
            <input name="language" maxLength={10} placeholder={u.lfgLanguage} aria-label={u.lfgLanguage} defaultValue="th" />
          </div>
          <input name="play_time" maxLength={60} placeholder={u.lfgTime} aria-label={u.lfgTime} />
          <input name="note" maxLength={300} placeholder={u.lfgNote} aria-label={u.lfgNote} />
          <div className="inline">
            <label style={{ flex: 1 }}>{u.lfgSlots}<input name="slots" type="number" min={1} max={9} defaultValue={1} /></label>
            <label style={{ flex: 1 }}>{u.lfgHours}<input name="hours" type="number" min={1} max={72} defaultValue={24} /></label>
          </div>
          <button className="btn-sm primary">{u.lfgNew}</button>
        </form>
      </details>
      <section className="card list" style={{ padding: "4px 16px", marginTop: 8 }}>
        {lfg.length === 0 && <p className="help">{u.lfgEmpty}</p>}
        {lfg.map((p) => {
          const mine = p.author_id === me;
          return (
            <div key={p.id} className="stack" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
              <div className="inline">
                <Avatar name={p.author_name} size={28} />
                <L href={`/u/${p.author_id}`} style={{ color: "inherit", fontWeight: 700 }}>{mine ? u.you : p.author_name}</L>
                {p.rank && <span className="badge">{p.rank}</span>}
                {p.language && <span className="badge">{p.language}</span>}
                <span className="badge">{p.joined}/{p.slots}</span>
              </div>
              {(p.play_time || p.note) && (
                <p style={{ margin: 0 }}>
                  {p.play_time && <><Icon name="clock" size={14} className="icon-inline" /> {p.play_time} </>}
                  {p.note}
                </p>
              )}
              <p className="help" style={{ margin: 0 }}>{u.lfgExpires} {new Date(p.expires_at).toLocaleString()}</p>
              <div className="inline">
                {mine ? (
                  <>
                    <button
                      className="btn-sm"
                      disabled={p.joined < 2}
                      onClick={async () => {
                        try {
                          goDm((await api<{ dm: string }>(`/chat/api/lfg/${p.id}/group`, { method: "POST" })).dm);
                        } catch (x) {
                          fail(x);
                        }
                      }}
                    >
                      {u.lfgGroup}
                    </button>
                    <button
                      className="btn-sm danger"
                      onClick={async () => {
                        await api(`/chat/api/lfg/${p.id}/close`, { method: "POST" });
                        window.location.reload();
                      }}
                    >
                      {u.lfgClose}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="btn-sm primary"
                      onClick={async () => {
                        try {
                          goDm((await api<{ dm: string }>(`/chat/api/lfg/${p.id}/join`, { method: "POST" })).dm);
                        } catch (x) {
                          fail(x);
                        }
                      }}
                    >
                      {u.lfgJoin}
                    </button>
                    <ReportButton u={u} targetType="lfg" targetId={p.id} />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}
