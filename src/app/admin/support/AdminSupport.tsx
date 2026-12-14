"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { useHub } from "@/lib/use-hub";
import { RobotHead } from "@/components/RobotAvatar";

type Kb = { id: string; lang: string; question: string; answer: string; link: string | null };
type Overview = {
  byModel: { model: string; requests: number; usd: number; perRequestUsd: number; todayUsd: number; fallbacks: number; aborted: number; truncated: number }[];
  config: { voiceModel: string; voiceModelDailyUsd: number; switchOn: boolean; hasKey: boolean; monthlyUsd: number; cutUsd: number; userDaily: number; retentionDays: number; searchOn: boolean; searchMonthlyUsd: number; searchDaily: number };
  spend: { requests: number; input_tokens: number; output_tokens: number; cache_write: number; cache_read: number; usd: number; perRequestUsd: number; search_requests: number; searchUsd: number };
  searchError: string | null;
  media: { limits: { imagesDaily: number; pdfsDaily: number; textsDaily: number; framesDaily: number; callMinutesDaily: number }; perImageUsd: number | null; perFrameUsd: number | null; perPdfPageUsd: number | null; perTextFileUsd: number | null; callMinutes: number };
  threads: { id: string; status: string; handoff: string | null; last_at: number; username: string | null; display_name: string | null; preview: string | null }[];
  kb: Kb[];
  unanswered: { id: string; question: string; lang: string | null; count: number }[];
  downvoted: { id: string; question: string; answer: string; lang: string | null }[];
  ratings: { up: number; down: number };
  persona: { name: string; role: string; tone: string; rules: string[]; facts: string[] };
};
type Msg = { id: string; role: string; content: string; created_at: number; source: string | null };
const usd = (n: number) => `$${n.toFixed(n < 0.01 ? 5 : 2)}`;

export function AdminSupport({ u, initial }: { u: UI; initial: Overview }) {
  const a = u.sup.adminUi;
  const [ov, setOv] = useState(initial);
  const [open, setOpen] = useState<{ id: string; name: string; status: string; messages: Msg[] } | null>(null);
  const [reply, setReply] = useState("");
  const [kbForm, setKbForm] = useState<Partial<Kb> & { unanswered_id?: string; downvote_id?: string }>({ lang: "th" });
  const [persona, setPersona] = useState({ ...initial.persona, rulesText: initial.persona.rules.join("\n"), factsText: initial.persona.facts.join("\n") });
  const [err, setErr] = useState<string | null>(null);
  const refresh = async () => setOv(await api<Overview>("/chat/api/admin/support"));
  const openThread = async (id: string) => {
    const d = await api<{ thread: { id: string; status: string; username: string | null; display_name: string | null }; messages: Msg[] }>(`/chat/api/admin/support/threads/${id}`);
    setOpen({ id, name: d.thread.display_name ?? d.thread.username ?? id.slice(0, 6), status: d.thread.status, messages: d.messages });
  };
  useHub((ev) => {
    if (ev.t === "support" || ev.t === "resync") {
      void refresh();
      if (open) void openThread(open.id);
    }
  });
  const run = async (f: () => Promise<unknown>) => {
    setErr(null);
    try {
      await f();
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "error");
    }
  };
  const pct = ov.config.monthlyUsd ? Math.min(100, (ov.spend.usd / ov.config.monthlyUsd) * 100) : 0;

  return (
    <div className="stack">
      <section className="card stack" data-testid="ai-spend">
        <div className="row" style={{ gap: 10, alignItems: "center" }}>
          <RobotHead size={40} mode={ov.config.switchOn && ov.config.hasKey ? "blink" : "sleep"} />
          <strong>{a.switch}: {ov.config.switchOn ? a.on : a.off}</strong>
          {!ov.config.hasKey && <span className="badge">{a.noKey}</span>}
        </div>
        <div>
          {a.spend}: <strong>{usd(ov.spend.usd)}</strong> / {usd(ov.config.monthlyUsd)} · {a.cap} {usd(ov.config.cutUsd)} · {ov.spend.requests} {a.requests} · {a.perReq} {usd(ov.spend.perRequestUsd)}
        </div>
        <progress max={100} value={pct} style={{ width: "100%" }} />
        {/* #kool-voice-short E: ค่าใช้จ่ายแยกโมเดล (เดือนนี้ · จากการใช้จริง) + โมเดลโหมดเสียง/เพดานต่อวัน */}
        <div className="help" data-testid="ai-model-spend">
          {a.byModel}: {ov.byModel.length === 0 ? "—" : ov.byModel.map((m) => `${m.model} ${usd(m.usd)} (${m.requests} · ${a.perReq} ${usd(m.perRequestUsd)} · ${a.today} ${usd(m.todayUsd)}${m.fallbacks ? ` · ${a.fallbacks} ${m.fallbacks}` : ""}${m.aborted ? ` · ${a.interrupted} ${m.aborted}` : ""}${m.truncated ? ` · ${a.truncated} ${m.truncated}` : ""})`).join(" · ")}
          <br />
          <span data-testid="ai-truncated">{a.truncated}: {ov.byModel.reduce((n, m) => n + m.truncated, 0)}</span>
          <br />
          {a.voiceModel}: {ov.config.voiceModel} · {a.voiceDaily} {usd(ov.config.voiceModelDailyUsd)}
        </div>
        <div data-testid="ai-search-spend">
          {a.search}: {ov.config.searchOn ? a.on : a.off} · {ov.spend.search_requests} · {usd(ov.spend.searchUsd)} / {usd(ov.config.searchMonthlyUsd)} · {ov.config.searchDaily}/{a.requests}
        </div>
        {ov.searchError && <div className="help">{a.searchError}: {ov.searchError}</div>}
        <div className="help" data-testid="ai-media-cost">
          {a.mediaCost}: {a.perImage} {ov.media.perImageUsd == null ? "—" : usd(ov.media.perImageUsd)} · {a.perFrame} {ov.media.perFrameUsd == null ? "—" : usd(ov.media.perFrameUsd)} · {a.perPdfPage} {ov.media.perPdfPageUsd == null ? "—" : usd(ov.media.perPdfPageUsd)} · {a.perTextFile} {ov.media.perTextFileUsd == null ? "—" : usd(ov.media.perTextFileUsd)} · {a.callMinutes} {ov.media.callMinutes}
          <br />
          {a.mediaLimits}: {ov.media.limits.imagesDaily} / {ov.media.limits.pdfsDaily} / {ov.media.limits.textsDaily} / {ov.media.limits.framesDaily} · {ov.media.limits.callMinutesDaily} min
        </div>
        <div className="help">
          in {ov.spend.input_tokens.toLocaleString()} · out {ov.spend.output_tokens.toLocaleString()} · cache w {ov.spend.cache_write.toLocaleString()} · cache r {ov.spend.cache_read.toLocaleString()} · {a.ratings} 👍 {ov.ratings.up} 👎 {ov.ratings.down}
        </div>
      </section>
      {err && <p className="err">{err}</p>}

      {open ? (
        <section className="card stack" data-testid="admin-thread">
          <button className="btn-sm" onClick={() => setOpen(null)}>{a.back}</button>
          <strong>{open.name} · {u.sup.status[open.status as keyof typeof u.sup.status] ?? open.status}</strong>
          {open.messages.map((m, i) => (
            <div key={m.id} className={`support-msg ${m.role === "admin" ? "mine" : m.role}`}>
              <div>
                <div className="bubble"><small className="help">{m.role}</small>{"\n"}{m.content}</div>
                {(m.role === "admin" || m.role === "ai") && (
                  <div className="support-actions">
                    <button
                      type="button"
                      onClick={() => {
                        const q = [...open.messages.slice(0, i)].reverse().find((x) => x.role === "user")?.content ?? "";
                        setKbForm({ lang: "th", question: q, answer: m.content });
                      }}
                    >
                      {a.remember}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api(`/chat/api/admin/support/threads/${open.id}/reply`, { method: "POST", body: JSON.stringify({ text: reply }) });
                setReply("");
                await openThread(open.id);
              });
            }}
          >
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} aria-label={a.reply} />
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button className="btn btn-primary" disabled={!reply.trim()}>{a.reply}</button>
              {(["open", "ai", "closed"] as const).map((s) => (
                <button key={s} type="button" className="btn-sm" onClick={() => void run(async () => (await api(`/chat/api/admin/support/threads/${open.id}/status`, { method: "PUT", body: JSON.stringify({ status: s }) }), await openThread(open.id)))}>
                  {s === "open" ? a.take : s === "ai" ? a.toAi : a.close}
                </button>
              ))}
            </div>
          </form>
        </section>
      ) : (
        <section className="card stack" data-testid="admin-threads">
          <strong>{a.threads}</strong>
          {ov.threads.length === 0 && <p className="help">{a.empty}</p>}
          {ov.threads.map((t) => (
            <button key={t.id} className="chatrow" style={{ textAlign: "left", width: "100%" }} onClick={() => void openThread(t.id)} data-status={t.status}>
              <span className="grow">
                <span className="line1">
                  <strong className="title">{t.display_name ?? t.username}</strong>
                  <span className="badge">{u.sup.status[t.status as keyof typeof u.sup.status] ?? t.status}{t.handoff ? ` · ${t.handoff}` : ""}</span>
                </span>
                <span className="line2"><span className="preview">{t.preview}</span></span>
              </span>
            </button>
          ))}
        </section>
      )}

      <section className="card stack" data-testid="admin-kb">
        <strong>{a.kb}</strong>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("/chat/api/admin/support/kb", { method: "POST", body: JSON.stringify(kbForm) });
              setKbForm({ lang: "th" });
            });
          }}
        >
          <label>{a.q}<input value={kbForm.question ?? ""} onChange={(e) => setKbForm({ ...kbForm, question: e.target.value })} /></label>
          <label>{a.a}<textarea rows={3} value={kbForm.answer ?? ""} onChange={(e) => setKbForm({ ...kbForm, answer: e.target.value })} /></label>
          <label>{a.link}<input value={kbForm.link ?? ""} onChange={(e) => setKbForm({ ...kbForm, link: e.target.value || null })} /></label>
          <select value={kbForm.lang ?? "th"} onChange={(e) => setKbForm({ ...kbForm, lang: e.target.value })} aria-label="lang">
            {["th", "en", "zh-Hans", "ko", "lo", "vi"].map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <button className="btn btn-primary" disabled={!kbForm.question?.trim() || !kbForm.answer?.trim()}>{kbForm.id ? a.save : a.kbAdd}</button>
        </form>
        {ov.kb.map((k) => (
          <div key={k.id} className="card" style={{ padding: 8 }}>
            <strong>{k.question}</strong> <span className="pill">{k.lang}</span>
            <div className="help" style={{ whiteSpace: "pre-wrap" }}>{k.answer}{k.link ? ` → ${k.link}` : ""}</div>
            <div className="support-actions">
              <button type="button" onClick={() => setKbForm(k)}>{a.edit}</button>
              <button type="button" onClick={() => void run(() => api(`/chat/api/admin/support/kb/${k.id}`, { method: "DELETE" }))}>{a.delete}</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card stack" data-testid="admin-unanswered">
        <strong>{a.unanswered}</strong>
        {ov.unanswered.map((q) => (
          <div key={q.id} className="row" style={{ gap: 8, alignItems: "center" }}>
            <span className="grow">{q.question} <span className="pill">×{q.count}</span></span>
            <button className="btn-sm" onClick={() => setKbForm({ lang: q.lang ?? "th", question: q.question, answer: "", unanswered_id: q.id })}>{a.kbAdd}</button>
          </div>
        ))}
      </section>

      <section className="card stack" data-testid="admin-downvoted">
        <strong>{a.downvoted}</strong>
        {ov.downvoted.map((d) => (
          <div key={d.id} className="card" style={{ padding: 8 }}>
            <strong>{d.question}</strong>
            <div className="help" style={{ whiteSpace: "pre-wrap" }}>{d.answer}</div>
            <div className="support-actions">
              <button type="button" onClick={() => setKbForm({ lang: d.lang ?? "th", question: d.question, answer: "", downvote_id: d.id })}>{a.kbAdd}</button>
              <button type="button" onClick={() => void run(() => api(`/chat/api/admin/support/downvotes/${d.id}`, { method: "DELETE" }))}>{a.dismiss}</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card stack" data-testid="admin-persona">
        <strong>{a.persona}</strong>
        <label>{a.name}<input value={persona.name} onChange={(e) => setPersona({ ...persona, name: e.target.value })} /></label>
        <label>{a.role}<input value={persona.role} onChange={(e) => setPersona({ ...persona, role: e.target.value })} /></label>
        <label>{a.tone}<input value={persona.tone} onChange={(e) => setPersona({ ...persona, tone: e.target.value })} /></label>
        <label>{a.rules}<textarea rows={4} value={persona.rulesText} onChange={(e) => setPersona({ ...persona, rulesText: e.target.value })} /></label>
        <label>{a.facts}<textarea rows={4} value={persona.factsText} onChange={(e) => setPersona({ ...persona, factsText: e.target.value })} /></label>
        <button
          className="btn btn-primary"
          onClick={() =>
            void run(() =>
              api("/chat/api/admin/support/persona", {
                method: "PUT",
                body: JSON.stringify({ name: persona.name, role: persona.role, tone: persona.tone, rules: persona.rulesText.split("\n"), facts: persona.factsText.split("\n") }),
              }),
            )
          }
        >
          {a.save}
        </button>
      </section>
    </div>
  );
}
