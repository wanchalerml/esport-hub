"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

type Status = { enabled: boolean; hasPassword: boolean; setAt: number | null; killSwitch: boolean; emails: string[] };

export function ReviewerAdmin({ u, initial }: { u: UI; initial: Status }) {
  const t = u.adminReviewer;
  const [st, setSt] = useState(initial);
  const [pw, setPw] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null); // รหัสผิดพลาดสั้น ๆ จาก API (เช่น csrf_token · super_admin_only)
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    setSt(await api<Status>("/chat/api/admin/reviewer-login").catch(() => st));
  };
  // POST/DELETE ต้องมี x-csrf-token → ใช้ api() (ใส่ header ให้) · ห้าม fetch ดิบ (checkCsrf ตอบ 403 csrf_token)
  const rotate = async () => {
    if (st.hasPassword && !confirm(t.rotateConfirm)) return;
    setBusy(true);
    setErr(null);
    setCopied(false);
    try {
      setPw((await api<{ password: string }>("/chat/api/admin/reviewer-login/rotate", { method: "POST" })).password);
      await refresh();
    } catch (e) {
      setErr((e as Error).message || "generic");
    }
    setBusy(false);
  };
  const disable = async () => {
    if (!confirm(t.disableConfirm)) return;
    setBusy(true);
    setErr(null);
    try {
      await api("/chat/api/admin/reviewer-login", { method: "DELETE" });
      setPw(null);
      await refresh();
    } catch (e) {
      setErr((e as Error).message || "generic");
    }
    setBusy(false);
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
      {err && <p className="err" data-testid="reviewer-admin-error">{t.failed} ({err})</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn primary" disabled={busy} onClick={rotate}>{t.rotate}</button>
        {st.hasPassword && <button type="button" className="btn" disabled={busy} onClick={disable}>{t.disable}</button>}
      </div>
    </section>
  );
}
