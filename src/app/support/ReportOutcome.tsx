"use client";
import { useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { withBase } from "@/lib/base-path";
import { shrink } from "@/app/settings/ReportProblem";

export type ReportLink = { id: string; kind: string | null; outcome: "confirmed" | "auto_closed" | "not_fixed" | null; latest: boolean };

/**
 * #report-reply: ใต้ข้อความ "แก้แล้ว" จากทีม Arena — [ใช้ได้แล้ว] [ยังไม่ได้]
 * ยังไม่ได้ = เล่าอาการ (ไม่บังคับ) + แนบรูปหน้าจอใหม่ ≤ 3 (ย่อในเครื่อง · ระบบรูปแจ้งปัญหาเดิม) → เปิดเรื่องเดิมกลับ
 */
export function ReportOutcome({ u, r, onDone }: { u: UI; r: ReportLink; onDone: () => void }) {
  const t = u.reportReply;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const [files, setFiles] = useState<Blob[]>([]);
  const note = useRef<HTMLTextAreaElement>(null);
  if (r.kind !== "fixed" || !r.latest) return null;
  if (r.outcome === "confirmed") return <p className="help report-outcome" data-testid="report-outcome">{t.thanksWorks}</p>;
  if (r.outcome) return null;
  async function confirm() {
    setBusy(true);
    setErr(false);
    try {
      await api(`/chat/api/report-problem/${r.id}/confirm`, { method: "POST" });
      onDone();
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  }
  async function sendNotFixed() {
    setBusy(true);
    setErr(false);
    try {
      const fd = new FormData();
      fd.set("note", note.current?.value ?? "");
      files.forEach((b, i) => fd.append("images", b, `shot-${i + 1}`));
      const res = await fetch(withBase(`/chat/api/report-problem/${r.id}/not-fixed`), { method: "POST", headers: { "x-csrf-token": csrfToken() }, body: fd });
      if (!res.ok) throw new Error(String(res.status));
      setOpen(false);
      onDone();
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="report-outcome" data-testid="report-outcome">
      {!open ? (
        <div className="support-actions">
          <button type="button" disabled={busy} onClick={() => void confirm()} data-testid="report-works">{t.works}</button>
          <button type="button" disabled={busy} onClick={() => setOpen(true)} data-testid="report-not-yet">{t.notYet}</button>
        </div>
      ) : (
        <div className="report-notyet stack" data-testid="report-notyet-form">
          <textarea ref={note} rows={2} maxLength={1000} placeholder={t.askNote} aria-label={t.askNote} />
          <label className="btn btn-ghost report-shot">
            {t.addShot}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              hidden
              data-testid="report-notyet-images"
              onChange={async (e) => {
                const picked = [...(e.target.files ?? [])].slice(0, 3);
                const out = (await Promise.all(picked.map(shrink))).filter((b): b is Blob => !!b);
                setFiles(out);
                e.target.value = "";
              }}
            />
          </label>
          {files.length > 0 && <span className="help" data-testid="report-notyet-count">{files.length} / 3</span>}
          <div className="support-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void sendNotFixed()} data-testid="report-notyet-send">{t.send}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>{t.cancel}</button>
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{t.failed}</p>}
    </div>
  );
}
