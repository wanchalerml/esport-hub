"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";

type Status = { enabled: boolean; hasPassword: boolean; setAt: number | null; killSwitch: boolean; emails: string[] };

export function ReviewerAdmin({ u, initial }: { u: UI; initial: Status }) {
  const t = u.adminReviewer;
  const [st, setSt] = useState(initial);
  const [pw, setPw] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const r = await fetch("/chat/api/admin/reviewer-login").catch(() => null);
    if (r?.ok) setSt((await r.json()) as Status);
  };
  const rotate = async () => {
    if (st.hasPassword && !confirm(t.rotateConfirm)) return;
    setBusy(true);
    setErr(false);
    setCopied(false);
    const r = await fetch("/chat/api/admin/reviewer-login/rotate", { method: "POST", cache: "no-store" }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setErr(true);
    setPw(((await r.json()) as { password: string }).password);
    await refresh();
  };
  const disable = async () => {
    if (!confirm(t.disableConfirm)) return;
    setBusy(true);
    const r = await fetch("/chat/api/admin/reviewer-login", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setErr(true);
    setPw(null);
    await refresh();
  };

  return (
    <section className="card stack" data-testid="admin-reviewer">
      <p className="help" style={{ margin: 0 }}>{t.help}</p>
      <p style={{ margin: 0 }}>
        <strong>{st.enabled ? t.on : t.off}</strong>
        {st.setAt ? ` · ${t.setAt} ${new Date(st.setAt).toLocaleString()}` : ""}
      </p>
      {st.killSwitch && <p className="help" style={{ margin: 0 }}>{t.kill}</p>}
      <div>
        <div className="help">{t.emails}</div>
        {st.emails.map((e) => (
          <code key={e} style={{ display: "block" }}>{e}</code>
        ))}
      </div>
      {pw && (
        <div className="stack" data-testid="reviewer-password-once">
          <p className="help" style={{ margin: 0 }}>{t.once}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <input readOnly value={pw} autoComplete="off" spellCheck={false} style={{ flex: 1, fontFamily: "monospace" }} onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await navigator.clipboard.writeText(pw).then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? t.copied : t.copy}
            </button>
          </div>
        </div>
      )}
      {err && <p className="err">{t.failed}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn primary" disabled={busy} onClick={rotate}>{t.rotate}</button>
        {st.hasPassword && <button type="button" className="btn" disabled={busy} onClick={disable}>{t.disable}</button>}
      </div>
    </section>
  );
}
