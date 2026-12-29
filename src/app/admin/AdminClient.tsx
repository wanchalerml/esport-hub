"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { PhotoThumb } from "@/components/PhotoViewer";

interface Report {
  id: string;
  target_type: string;
  target_id: string;
  room: string | null;
  reason: string;
  details: string | null;
  snapshot: string | null;
  status: string;
  created_at: number;
}
interface Usage {
  ai?: { neurons: number; requests: number; limit: number };
  files?: { bytes: number; files: number; limit: number };
  limit: number;
  today: string;
  selfToday: number;
  self: { day: string; worker: string; requests: number }[];
  account: null | { error: string } | { total: number; pagesFunctions: number; workers: { script: string; requests: number }[] };
}

interface Media {
  gb: number;
  today: { day: string; sfu: number; turn: number; p2p: number; billable: number };
  dailyCapBytes: number;
  pct: number;
  videoCapped: boolean;
  month: { month: string; billable: number; capBytes: number };
  monthlyCapGb: number;
  alerts: { level: number; created_at: number }[];
  configured: { sfu: boolean; turn: boolean; analytics: boolean };
}

export function AdminClient({ u, reports, usage, media }: { u: UI; reports: Report[]; usage: Usage; media: Media }) {
  const gb = (b: number) => (b / media.gb).toFixed(b < media.gb ? 3 : 1);
  const monthPct = Math.min(100, Math.round((media.month.billable / media.month.capBytes) * 1000) / 10);
  const [done, setDone] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const acc = usage.account && "total" in usage.account ? usage.account : null;
  const pct = (n: number) => Math.min(100, Math.round((n / usage.limit) * 1000) / 10);
  const act = async (r: Report, status: "reviewing" | "actioned" | "dismissed") => {
    await api(`/chat/api/admin/reports/${r.id}`, { method: "PATCH", body: JSON.stringify({ status, note: notes[r.id] || null }) });
    setDone((d) => ({ ...d, [r.id]: status }));
  };

  return (
    <>
      <h2 className="section-title">{u.usage} ({usage.today} UTC)</h2>
      <section className="card stack">
        <div>
          <strong>{u.selfRequests}: {usage.selfToday.toLocaleString()}</strong> / {usage.limit.toLocaleString()} ({pct(usage.selfToday)}%)
          <div className="meter"><span style={{ width: `${pct(usage.selfToday)}%` }} /></div>
        </div>
        {usage.ai && (
          <div>
            <strong>{u.aiNeurons}: {Math.round(usage.ai.neurons).toLocaleString()}</strong> / {usage.ai.limit.toLocaleString()} ({Math.round((usage.ai.neurons / usage.ai.limit) * 1000) / 10}%) · {usage.ai.requests.toLocaleString()} {u.aiRequests}
            <div className="meter"><span style={{ width: `${Math.min(100, (usage.ai.neurons / usage.ai.limit) * 100)}%`, background: usage.ai.neurons > usage.ai.limit * 0.8 ? "var(--danger)" : undefined }} /></div>
          </div>
        )}
        {usage.files && (
          <div>
            <strong>{u.fileStorage}: {(usage.files.bytes / 1024 ** 2).toFixed(1)} MB</strong> / {(usage.files.limit / 1024 ** 3).toFixed(0)} GB ({Math.round((usage.files.bytes / usage.files.limit) * 1000) / 10}%) · {usage.files.files.toLocaleString()} {u.filesCount}
            <div className="meter"><span style={{ width: `${Math.min(100, (usage.files.bytes / usage.files.limit) * 100)}%`, background: usage.files.bytes > usage.files.limit * 0.8 ? "var(--danger)" : undefined }} /></div>
          </div>
        )}
        {acc ? (
          <div>
            <strong>{u.accountRequests}: {acc.total.toLocaleString()}</strong> ({pct(acc.total)}%)
            <div className="meter"><span style={{ width: `${pct(acc.total)}%`, background: pct(acc.total) > 80 ? "var(--danger)" : undefined }} /></div>
            <p className="help">
              {acc.workers.map((w) => `${w.script}: ${w.requests.toLocaleString()}`).join(" · ")}
              {acc.pagesFunctions ? ` · Pages Functions: ${acc.pagesFunctions.toLocaleString()}` : ""}
            </p>
          </div>
        ) : (
          <p className="help">{usage.account && "error" in usage.account ? `${u.error}: ${usage.account.error}` : u.accountNotConfigured}</p>
        )}
        <details>
          <summary>{u.last14}</summary>
          {usage.self.map((d) => (
            <div key={d.day + d.worker} className="row">
              <span className="grow">{d.day}</span>
              <span>{d.requests.toLocaleString()}</span>
            </div>
          ))}
        </details>
        <p className="help" style={{ margin: 0 }}>{u.freeLimit}: {usage.limit.toLocaleString()}/day</p>
      </section>

      <h2 className="section-title">{u.mediaTitle}</h2>
      <section className="card stack">
        {media.videoCapped ? (
          <p className="banner" style={{ margin: 0 }}>{u.mediaCapped}</p>
        ) : media.alerts.some((a) => a.level === 80) ? (
          <p className="banner" style={{ margin: 0 }}>{u.mediaAlert80}</p>
        ) : null}
        <div>
          <strong>
            {u.mediaToday}: {gb(media.today.billable)} GB
          </strong>{" "}
          / {gb(media.dailyCapBytes)} GB ({media.pct}%)
          <div className="meter">
            <span style={{ width: `${Math.min(100, media.pct)}%`, background: media.pct >= 80 ? "var(--danger)" : undefined }} />
          </div>
          <p className="help" style={{ margin: "4px 0 0" }}>
            SFU {gb(media.today.sfu)} GB · TURN {gb(media.today.turn)} GB · P2P ({u.direct}) {gb(media.today.p2p)} GB
          </p>
        </div>
        <div>
          <strong>
            {u.mediaMonth} ({media.month.month}): {gb(media.month.billable)} GB
          </strong>{" "}
          / {media.monthlyCapGb.toLocaleString()} GB ({monthPct}%)
          <div className="meter"><span style={{ width: `${monthPct}%` }} /></div>
        </div>
        <p className="help" style={{ margin: 0 }}>
          Realtime SFU: {media.configured.sfu ? "✓" : u.mediaNotConfigured} · TURN: {media.configured.turn ? "✓" : u.mediaNotConfigured} · Analytics:{" "}
          {media.configured.analytics ? "✓" : u.mediaNotConfigured}
        </p>
      </section>

      <h2 className="section-title">{u.reviewQueue} ({reports.length})</h2>
      {reports.length === 0 && <p className="help">{u.queueEmpty}</p>}
      {reports.map((r) => {
        const snap = r.snapshot ? (JSON.parse(r.snapshot) as { content?: string | null; author_id?: string; attachments?: string[]; deleted_at?: number | null; post?: { id: string; author_id: string; body: string; party_topic?: string | null } }) : null;
        return (
          <section key={r.id} className="card stack" style={{ opacity: done[r.id] ? 0.5 : 1 }}>
            <div className="inline">
              <span className="badge">{r.target_type}</span>
              <strong>{u.reasons[r.reason] ?? r.reason}</strong>
              <span className="badge">{done[r.id] ?? r.status}</span>
            </div>
            <p className="help" style={{ margin: 0 }}>
              {new Date(r.created_at).toLocaleString()} · {r.target_type === "user" ? <a href={`/chat/u/${r.target_id}`}>{r.target_id.slice(0, 8)}</a> : r.target_type === "server" ? <a href={`/chat/s/${r.target_id}`}>{r.target_id.slice(0, 8)}</a> : r.room}
            </p>
            {r.details && <p style={{ margin: 0 }}>“{r.details}”</p>}
            {snap && (
              <blockquote style={{ margin: 0, padding: "6px 10px", borderLeft: "3px solid var(--line)" }}>
                <span className="help">{(snap.author_id ?? snap.post?.author_id)?.slice(0, 8)}{snap.deleted_at ? " · deleted" : ""}</span>
                <div className="text" style={{ whiteSpace: "pre-wrap" }}>{snap.content ?? [snap.post?.party_topic, snap.post?.body].filter(Boolean).join("\n")}</div>
                {snap.attachments?.map((k) => (
                  <PhotoThumb key={k} src={`/chat/api/media/${k}`} labels={u.photoView}>
                    <img src={`/chat/api/media/${k}`} alt="" loading="lazy" style={{ maxWidth: "100%", maxHeight: 200 }} />
                  </PhotoThumb>
                ))}
              </blockquote>
            )}
            <input placeholder={u.note} value={notes[r.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
            <div className="inline">
              {r.status === "open" && <button className="btn-sm" onClick={() => act(r, "reviewing")}>{u.markReviewing}</button>}
              <button className="btn-sm primary" onClick={() => act(r, "actioned")}>{u.markActioned}</button>
              <button className="btn-sm" onClick={() => act(r, "dismissed")}>{u.markDismissed}</button>
              {r.target_type === "message" && r.room && (
                <button
                  className="btn-sm danger"
                  onClick={async () => {
                    await api("/chat/api/admin/messages/hide", { method: "POST", body: JSON.stringify({ room: r.room, id: r.target_id }) });
                    setDone((d) => ({ ...d, [r.id]: "hidden" }));
                  }}
                >
                  {u.hideMessage}
                </button>
              )}
              {snap?.post && (
                <button
                  className="btn-sm danger"
                  data-testid="admin-hide-post"
                  onClick={async () => {
                    await api(`/chat/api/admin/posts/${snap.post!.id}/hide`, { method: "POST" }).catch((e: Error) => {
                      if (e.message !== "not_found") throw e; // เจ้าของลบไปแล้ว = ซ่อนอยู่แล้ว
                    });
                    setDone((d) => ({ ...d, [r.id]: "hidden" }));
                  }}
                >
                  {u.hidePost}
                </button>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}
