"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

type Member = { id: string; message: string; created_at: number; name: string | null; when: string };

/** #report-dedupe: เรื่องที่รวมไว้ในกลุ่ม + แยกออก · รวมกลุ่มนี้เข้ากับ #รหัสอื่น */
export function ReportGroup({ t, id, members }: { t: UI["adminReports"]; id: string; members: Member[] }) {
  const router = useRouter();
  const [into, setInto] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  async function go(path: string, body?: object) {
    setBusy(true);
    setErr(false);
    try {
      await api(path, { method: "POST", body: JSON.stringify(body ?? {}) });
      setInto("");
      router.refresh();
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="admin-report-group">
      {members.length > 0 && (
        <details data-testid="report-members">
          <summary>{t.members.replace("{n}", String(members.length))}</summary>
          <ul>
            {members.map((m) => (
              <li key={m.id} data-testid="report-member">
                <span className="help">
                  {m.when} · {m.name ?? t.deleted} · #{m.id.slice(0, 8)}
                </span>
                <p className="admin-report-msg">{m.message}</p>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void go(`/chat/api/admin/reports/${m.id}/split`)} data-testid="report-split">
                  {t.split}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <form
        className="admin-report-merge"
        onSubmit={(e) => {
          e.preventDefault();
          if (into.trim()) void go(`/chat/api/admin/reports/${id}/merge`, { into: into.trim() });
        }}
      >
        <label>
          <span className="help">{t.mergeInto}</span>
          <input value={into} onChange={(e) => setInto(e.target.value)} placeholder={t.mergePlaceholder} maxLength={37} autoComplete="off" spellCheck={false} data-testid="report-merge-into" />
        </label>
        <button type="submit" className="btn btn-ghost" disabled={busy || !into.trim()} data-testid="report-merge">
          {t.merge}
        </button>
        {err && <span className="err" role="alert">{t.mergeFailed}</span>}
      </form>
    </div>
  );
}
