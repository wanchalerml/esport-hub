"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

const TEMPLATES = ["fixed", "looking", "need_info", "thanks"] as const;

/** #report-reply: ตอบผู้แจ้ง — ข้อความสำเร็จรูป (ส่งเป็นภาษาแอปของผู้แจ้ง) หรือพิมพ์เอง → เข้าแชทผู้ช่วยของเขา */
export function ReportReply({ t, id, disabled }: { t: UI["reportReply"]; id: string; disabled?: boolean }) {
  const router = useRouter();
  const [tpl, setTpl] = useState<(typeof TEMPLATES)[number] | "">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<"sent" | "failed" | null>(null);
  if (disabled) return <p className="help">{t.gone}</p>;
  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/chat/api/admin/reports/${id}/reply`, { method: "POST", body: JSON.stringify({ template: tpl || undefined, text: text.trim() || undefined }) });
      setMsg("sent");
      setText("");
      setTpl("");
      router.refresh();
    } catch {
      setMsg("failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="report-reply" data-testid="report-reply">
      <summary className="btn btn-ghost">{t.adminReply}</summary>
      <div className="stack">
        <label>
          {t.adminTemplate}
          <select value={tpl} onChange={(e) => setTpl(e.target.value as typeof tpl)} data-testid="reply-template">
            <option value="">—</option>
            {TEMPLATES.map((k) => <option key={k} value={k}>{t.tpl[k]}</option>)}
          </select>
        </label>
        {tpl && <p className="help report-reply-preview">{t.templates[tpl]}</p>}
        <textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.adminOwn} aria-label={t.adminOwn} data-testid="reply-text" />
        <button type="button" className="btn btn-primary" disabled={busy || (!tpl && !text.trim())} onClick={() => void send()} data-testid="reply-send">{t.adminSend}</button>
        {msg === "sent" && <span className="help" role="status">{t.adminSent}</span>}
        {msg === "failed" && <span className="err" role="alert">{t.failed}</span>}
      </div>
    </details>
  );
}
