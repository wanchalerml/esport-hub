"use client";
import { useMemo, useState } from "react";
import { ConsentText } from "@/components/SttPairConsent";
import { sttPairConsentFor } from "@/consent/stt-pairs";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { VoiceRecorder, type VoiceClip } from "../../c/[room]/Voice";

type Status = { enabled: boolean; minor: boolean; consented: boolean; consent_version: string; script_review: string; lang?: string; items: { id: string; ref: string; done: boolean }[] };
type Draft = { draft_id: string; text: string };

/** อ่าน → ถอดทันที → ถูก/แก้คำ → ประโยคถัดไป (#lao-record-verify) */
export function LabClient({ u, locale, token, initial }: { u: UI; locale: string; token: string; initial: Status }) {
  const [s, setS] = useState(initial);
  const [age, setAge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fix, setFix] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const base = `/chat/api/voice-lab/${encodeURIComponent(token)}`;
  const done = s.items.filter((i) => i.done).length;
  const line = useMemo(() => s.items.find((i) => !i.done && !skipped.includes(i.id)) ?? s.items.find((i) => !i.done) ?? null, [s, skipped]);
  const reload = async () => setS(await api<Status>(base));
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr(e instanceof Error && e.message && !/^[a-z_]+$/.test(e.message) ? e.message : u.error); // รหัส error ดิบ = ข้อความกลาง
    }
    setBusy(false);
  };

  if (!s.enabled) return <p className="help" data-testid="lab-disabled">{u.sttPairDisabled}</p>;
  if (s.minor) return <p className="help" data-testid="lab-minor">{u.labMinor}</p>;
  if (!s.consented)
    return (
      <section className="card stack stt-consent" data-testid="lab-consent">
        <p style={{ margin: 0 }}>{u.labIntro}</p>
        <ConsentText u={u} locale={locale} />
        <label className="row" style={{ gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} data-testid="lab-age" />
          {u.labAge18}
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!age || busy}
          data-testid="lab-agree"
          onClick={() => void run(async () => (await api("/chat/api/stt-pairs/consent", { method: "PUT", body: JSON.stringify({ on: true, consent_version: s.consent_version }) }), await reload()))}
        >
          {sttPairConsentFor(locale).agree}
        </button>
        {err && <p className="err">{err}</p>}
      </section>
    );

  const upload = (c: VoiceClip) =>
    run(async () => {
      const r = await fetch(`${base}/take?script=${encodeURIComponent(line!.id)}&dur=${Math.round(c.dur)}`, {
        method: "POST",
        headers: { "Content-Type": c.blob.type || "audio/webm", "x-csrf-token": csrfToken() },
        body: c.blob,
      });
      const j = (await r.json()) as Draft & { error?: string };
      if (!r.ok) throw new Error(j.error === "transcribe_quota" ? u.voiceTranscribeQuota : j.error === "transcribe_user_limit" ? u.voiceTranscribeUserLimit : u.error);
      setDraft(j);
      setFix(null);
    });
  const confirm = (text: string | null) =>
    run(async () => {
      await api(`${base}/confirm`, { method: "POST", body: JSON.stringify({ draft_id: draft!.draft_id, text }) });
      setDraft(null);
      setFix(null);
      await reload();
    });
  const retake = () => run(async () => (await api(`${base}/draft/${draft!.draft_id}`, { method: "DELETE" }), setDraft(null), setFix(null)));

  return (
    <div className="stack lab" data-testid="lab">
      <p className="help" style={{ margin: 0 }}>{u.labIntro}</p>
      {s.script_review !== "ok" && <p className="help" style={{ margin: 0 }}><span className="badge">{u.labScriptDraft}</span></p>}
      <div className="lab-progress" role="progressbar" aria-valuemin={0} aria-valuemax={s.items.length} aria-valuenow={done} data-testid="lab-progress">
        <i style={{ width: `${(done / s.items.length) * 100}%` }} />
        <span>{u.labProgress.replace("{n}", String(done)).replace("{total}", String(s.items.length))}</span>
      </div>
      {!line ? (
        <p className="card" data-testid="lab-all-done">{u.labAllDone}</p>
      ) : (
        <section className="card stack" data-testid="lab-line" data-id={line.id}>
          <span className="help">{u.labRead}</span>
          <p className="lab-ref" lang={s.lang ?? "lo"}>{line.ref}</p>
          {!draft ? (
            <>
              <p className="help" style={{ margin: 0 }}>{u.labHold}</p>
              <div className="lab-rec">
                <VoiceRecorder u={u} disabled={busy} maxMs={60_000} onClip={(c) => void upload(c)} onError={setErr} />
                <button type="button" className="btn-sm" disabled={busy} onClick={() => setSkipped((x) => [...x, line.id])}>
                  {u.labSkip}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="help">{u.labHeard}</span>
              {fix === null ? (
                <p className="lab-heard" lang={s.lang ?? "lo"} data-testid="lab-heard">{draft.text || u.labNoSpeech}</p>
              ) : (
                <textarea lang={s.lang ?? "lo"} rows={2} value={fix} maxLength={2000} autoFocus aria-label={u.labFix} data-testid="lab-fix-input" onChange={(e) => setFix(e.target.value)} />
              )}
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {fix === null ? (
                  <>
                    <button type="button" className="btn btn-primary" disabled={busy || !draft.text} data-testid="lab-correct" onClick={() => void confirm(null)}>
                      {u.labCorrect}
                    </button>
                    <button type="button" className="btn" disabled={busy} data-testid="lab-fix" onClick={() => setFix(draft.text || line.ref)}>
                      {u.labFix}
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-primary" disabled={busy || !fix.trim()} data-testid="lab-fix-save" onClick={() => void confirm(fix)}>
                    {u.labSave}
                  </button>
                )}
                <button type="button" className="btn-sm" disabled={busy} data-testid="lab-retake" onClick={() => void retake()}>
                  {u.labRetake}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
