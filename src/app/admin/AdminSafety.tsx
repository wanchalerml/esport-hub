"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import type { ClientErrorDay } from "@/server/services/client-errors";

interface Props {
  u: UI;
  feedback: { id: string; kind: string; message: string; page: string | null; author: string | null; created_at: number; app_version?: string | null; browser?: string | null; os?: string | null; recent_errors?: string | null; images?: number }[];
  errors: { day: string; key: string; count: number; last_message: string | null }[];
  clientErrors: ClientErrorDay[];
  lists: { words: { word: string; lang: string }[]; domains: { domain: string; reason: string | null }[] };
  codes: { code: string; max_uses: number; uses: number; expires_at: number | null; note: string | null }[];
  waitlist: { total: number };
  betaMode: boolean;
  isSuper: boolean;
}

function recentErrors(j: string | null | undefined): { area: string; code: string }[] {
  try {
    const v = JSON.parse(j ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** เครื่องมือแอดมินระบบ (#esport-safety): แจ้งบั๊ก, error, รายการคำ/โดเมน, โค้ดเบต้า, ข้อมูลจราจร */
export function AdminSafety({ u, feedback, errors, clientErrors, lists, codes, waitlist, betaMode, isSuper }: Props) {
  const reload = () => window.location.reload();
  const [newCode, setNewCode] = useState<string | null>(null);
  const [traffic, setTraffic] = useState<string | null>(null);
  return (
    <>
      <h2 className="section-title">{u.feedbackTitle} ({feedback.length})</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {feedback.length === 0 && <p className="help">—</p>}
        {feedback.map((f) => (
          <div key={f.id} className="row" style={{ alignItems: "flex-start" }}>
            <span className="badge">{f.kind}</span>
            <span className="grow" style={{ whiteSpace: "normal" }}>
              {f.message}
              <br />
              <span className="help feedback-meta">
                <span>{f.author} · {f.page} · {new Date(f.created_at).toLocaleString()}</span>
                {(f.app_version || f.browser || f.os) && <span>{[f.app_version, f.browser, f.os].filter(Boolean).join(" · ")}</span>}
              </span>
              {recentErrors(f.recent_errors).length > 0 && (
                <span className="help" data-testid="feedback-errors">
                  {u.reportProblem.adminErrors}: {recentErrors(f.recent_errors).map((e) => `${e.area}:${e.code}`).join(", ")}
                </span>
              )}
              {!!f.images && (
                <span className="feedback-images" aria-label={u.reportProblem.adminImages}>
                  {Array.from({ length: f.images }, (_, i) => (
                    <a key={i} href={`/chat/api/admin/feedback/${f.id}/images/${i + 1}`} target="_blank" rel="noopener noreferrer">
                      <img src={`/chat/api/admin/feedback/${f.id}/images/${i + 1}`} alt={`${u.reportProblem.adminImages} ${i + 1}`} loading="lazy" />
                    </a>
                  ))}
                </span>
              )}
            </span>
            <button className="btn-sm" onClick={async () => (await api(`/chat/api/admin/feedback/${f.id}/done`, { method: "POST" }), reload())}>{u.markDone}</button>
          </div>
        ))}
      </section>

      <h2 className="section-title">{u.errorsTitle}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {errors.length === 0 && <p className="help">—</p>}
        {errors.map((e) => (
          <div key={e.day + e.key} className="row" style={{ alignItems: "flex-start" }}>
            <span className="badge">{e.count}</span>
            <span className="grow" style={{ whiteSpace: "normal" }}>
              <code style={{ fontSize: 12 }}>{e.key}</code>
              <br />
              <span className="help">{e.day} · {e.last_message}</span>
            </span>
          </div>
        ))}
      </section>

      {/* #client-error-log: ยอดรายวันตามรหัส (ไม่มีเนื้อหา/ตัวตน) */}
      <h2 className="section-title">{u.clientErrorsTitle}</h2>
      <section className="card" data-testid="client-errors" style={{ padding: "8px 12px" }}>
        <p className="help" style={{ marginTop: 0 }}>{u.clientErrorsHelp}</p>
        {clientErrors.length === 0 ? (
          <p className="help">—</p>
        ) : (
          <div style={{ overflowX: "auto", maxWidth: "100%" }}>
            <table className="client-errors-table">
              <thead>
                <tr>
                  <th>{u.clientErrorsCols.day}</th>
                  <th>{u.clientErrorsCols.area}</th>
                  <th>{u.clientErrorsCols.code}</th>
                  <th>{u.clientErrorsCols.count}</th>
                  <th>{u.clientErrorsCols.users}</th>
                  <th>{u.clientErrorsCols.browser}</th>
                  <th>{u.clientErrorsCols.mime}</th>
                </tr>
              </thead>
              <tbody>
                {clientErrors.map((e) => (
                  <tr key={`${e.day}:${e.area}:${e.code}`}>
                    <td>{e.day}</td>
                    <td>{e.area}</td>
                    <td><code>{e.code}</code></td>
                    <td>{e.n}</td>
                    <td>{e.users}</td>
                    <td>{e.top_browser ?? "—"}</td>
                    <td>{e.top_mime ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <h2 className="section-title">{u.safetyListsTitle}</h2>
      <section className="card stack">
        <div className="inline">
          {lists.words.map((w) => (
            <button key={w.word} className="btn-sm" title={u.delete} onClick={async () => (await api(`/chat/api/admin/safety/words/${encodeURIComponent(w.word)}`, { method: "DELETE" }), reload())}>
              {w.word} ({w.lang}) <Icon name="x" size={14} />
            </button>
          ))}
        </div>
        <form
          className="inline"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            await api("/chat/api/admin/safety/words", { method: "POST", body: JSON.stringify({ word: f.get("word"), lang: f.get("lang") }) });
            reload();
          }}
        >
          <input name="word" required minLength={2} maxLength={40} aria-label={u.addWord} />
          <select name="lang" defaultValue="th" aria-label="lang" style={{ flex: "0 0 70px" }}>
            <option value="th">th</option>
            <option value="en">en</option>
            <option value="zh">zh</option>
            <option value="ko">ko</option>
            <option value="lo">lo</option>
          </select>
          <button className="btn-sm primary">{u.addWord}</button>
        </form>
        <div className="inline">
          {lists.domains.map((d) => (
            <button key={d.domain} className="btn-sm" title={u.delete} onClick={async () => (await api(`/chat/api/admin/safety/domains/${encodeURIComponent(d.domain)}`, { method: "DELETE" }), reload())}>
              {d.domain} <Icon name="x" size={14} />
            </button>
          ))}
        </div>
        <form
          className="inline"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            await api("/chat/api/admin/safety/domains", { method: "POST", body: JSON.stringify({ domain: f.get("domain") }) });
            reload();
          }}
        >
          <input name="domain" required placeholder="example.com" aria-label={u.addDomain} />
          <button className="btn-sm primary">{u.addDomain}</button>
        </form>
      </section>

      <h2 className="section-title">
        {u.betaCodesTitle} {betaMode ? "· BETA_MODE ✓" : ""} · {u.waitlistCount} {waitlist.total}
      </h2>
      <section className="card stack">
        <form
          className="inline"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const r = await api<{ code: string }>("/chat/api/admin/beta-codes", {
              method: "POST",
              body: JSON.stringify({ max_uses: Number(f.get("max")) || 1, expires_in_days: Number(f.get("days")) || null, note: f.get("note") || null }),
            });
            setNewCode(r.code);
          }}
        >
          <input name="max" type="number" min={1} max={1000} defaultValue={5} aria-label="max uses" style={{ flex: "0 0 70px" }} />
          <input name="days" type="number" min={1} placeholder="days" aria-label="days" style={{ flex: "0 0 70px" }} />
          <input name="note" placeholder="note" aria-label="note" />
          <button className="btn-sm primary">{u.createCode}</button>
        </form>
        {newCode && <p><code>{newCode}</code></p>}
        {codes.map((c) => (
          <p key={c.code} className="help" style={{ margin: 0 }}>
            <code>{c.code}</code> · {c.uses}/{c.max_uses} {c.expires_at ? `· ${new Date(c.expires_at).toLocaleDateString()}` : ""} {c.note ?? ""}
          </p>
        ))}
      </section>

      {isSuper && (
        <>
          <h2 className="section-title">{u.trafficTitle}</h2>
          <form
            className="card inline"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const q = new URLSearchParams();
              if (f.get("user")) q.set("user", String(f.get("user")));
              const rows = await api<unknown[]>(`/chat/api/admin/traffic?${q}`);
              const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
              setTraffic(URL.createObjectURL(blob));
            }}
          >
            <input name="user" placeholder={u.userIdOptional} aria-label={u.userIdOptional} />
            <button className="btn-sm primary">{u.trafficExport}</button>
            {traffic && <a href={traffic} download="traffic.json">traffic.json</a>}
          </form>
        </>
      )}
    </>
  );
}
