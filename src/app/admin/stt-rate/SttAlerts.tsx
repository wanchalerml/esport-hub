"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { ts } from "@/lib/text-size";

type EvalResult = { clips: number; models: { id: string; cer: number | null; failed: number }[] };
type Alert = { week: string; lang: string; rate: number; sample: number; issue_number: number | null; eval: EvalResult | null };

/** #stt-correct-alert: สัปดาห์ที่อัตราแก้ > 30% · ประเมินโมเดลฟรี (คนตัดสิน ไม่สลับเอง) · Azure แสดงเป็นตัวเลือกเท่านั้น */
export function SttAlerts({ u, alerts, names }: { u: UI; alerts: Alert[]; names: Record<string, string> }) {
  const [list, setList] = useState(alerts);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  if (!list.length) return null;
  const evaluate = async (a: Alert) => {
    setBusy(`${a.week}:${a.lang}`);
    setErr("");
    try {
      const r = await api<EvalResult>("/chat/api/admin/stt-alerts/eval", { method: "POST", body: JSON.stringify({ week: a.week, lang: a.lang }) });
      setList((l) => l.map((x) => (x === a ? { ...x, eval: r } : x)));
    } catch (e) {
      setErr(e instanceof Error && e.message === "transcribe_quota" ? u.voiceTranscribeQuota : u.error);
    }
    setBusy(null);
  };
  return (
    <section className="card stack stt-alerts" data-testid="stt-alerts" role="alert">
      <h2 style={{ margin: 0, fontSize: ts(16) }}>⚠️ {u.sttAlertTitle}</h2>
      <p className="help" style={{ margin: 0 }}>{u.sttAlertHelp}</p>
      {list.map((a) => (
        <div key={`${a.week}:${a.lang}`} className="stack" style={{ gap: 6 }} data-testid="stt-alert" data-lang={a.lang}>
          <strong>
            {u.sttAlertLine.replace("{lang}", names[a.lang] ?? a.lang).replace("{week}", a.week).replace("{rate}", String(a.rate)).replace("{n}", String(a.sample))}
            {a.issue_number ? ` · #${a.issue_number}` : ""}
          </strong>
          {a.eval ? (
            a.eval.clips === 0 ? (
              <p className="help" style={{ margin: 0 }}>{u.sttAlertNoPairs}</p>
            ) : (
              <table className="stt-rate-table" style={{ minWidth: 0 }} data-testid="stt-alert-eval">
                <caption className="help">{u.sttAlertClips.replace("{n}", String(a.eval.clips))}</caption>
                <thead>
                  <tr>
                    <th scope="col">{u.sttAlertModel}</th>
                    <th scope="col">CER</th>
                  </tr>
                </thead>
                <tbody>
                  {a.eval.models.map((m) => (
                    <tr key={m.id}>
                      <th scope="row">
                        <code>{m.id}</code>
                        {m.id === "turbo-vocab" ? ` (${u.sttAlertCurrent})` : ""}
                      </th>
                      <td>
                        {m.cer == null ? "–" : `${m.cer}%`}
                        {m.failed ? ` · ${u.sttAlertFailed.replace("{n}", String(m.failed))}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : null}
          <div>
            <button type="button" className="btn-sm btn-primary" disabled={busy !== null} data-testid="stt-alert-eval-btn" onClick={() => void evaluate(a)}>
              {busy === `${a.week}:${a.lang}` ? "…" : u.sttAlertEval}
            </button>
          </div>
        </div>
      ))}
      <p className="help" style={{ margin: 0 }} data-testid="stt-alert-azure">{u.sttAlertAzure}</p>
      {err && <p className="err">{err}</p>}
    </section>
  );
}
