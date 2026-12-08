"use client";
import { useState } from "react";
import { SOURCE_URL } from "@/lib/source";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

/** PDPA (ดาวน์โหลด/ลบบัญชี) + แจ้งบั๊ก + ลิงก์ร่างกฎหมาย */
export function SafetySettings({ u, part }: { u: UI; part: "feedback" | "data" }) {
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  return (
    <>
      {part === "feedback" && <>
      <h2 className="section-title">{u.reportBug}</h2>
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            await api("/chat/api/feedback", { method: "POST", body: JSON.stringify({ kind: f.get("kind"), message: f.get("message"), page: document.referrer || location.pathname }) });
            setSent(true);
            (e.target as HTMLFormElement).reset();
          } catch (x) {
            setErr(u.safetyErrors[x instanceof Error ? x.message : ""] ?? u.error);
          }
        }}
      >
        <select name="kind" defaultValue="bug" aria-label={u.reportBug}>
          <option value="bug">{u.bug}</option>
          <option value="feedback">{u.feedbackKind}</option>
        </select>
        <textarea name="message" required minLength={3} maxLength={2000} rows={3} aria-label={u.reportBug} style={{ width: "100%", font: "inherit", padding: 8, borderRadius: 10, border: "1px solid var(--line)", background: "var(--bg)", color: "var(--fg)" }} />
        <button className="btn-sm primary">{u.reportBug}</button>
        {sent && <p className="help" role="status">{u.sent}</p>}
        {err && <p className="err">{err}</p>}
      </form>

      </>}
      {part === "data" && <>
      <h2 className="section-title">{u.myData}</h2>
      <section className="card stack">
        <a className="btn" href="/chat/api/me/export" download data-guide="download">{u.downloadData}</a>
        <details>
          <summary style={{ color: "var(--danger)" }}>{u.deleteAccount}</summary>
          <p className="help">{u.deleteWarn}</p>
          <div className="inline">
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" aria-label="DELETE" />
            <button
              className="btn-sm danger"
              disabled={confirm !== "DELETE"}
              onClick={async () => {
                await api("/chat/api/me/delete", { method: "POST", body: JSON.stringify({ confirm }) });
                window.location.href = withBase("/");
              }}
            >
              {u.deleteAccount}
            </button>
          </div>
        </details>
        <p className="help" style={{ margin: 0 }}>
          <a href="/chat/privacy">{u.privacy}</a> · <a href="/chat/terms">{u.terms}</a> · <a href="/chat/guidelines">{u.guidelines}</a> ({u.draftLegal}) · <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{u.sourceCode}</a>
        </p>
      </section>
      </>}
    </>
  );
}
