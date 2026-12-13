"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

type State = "new" | "reviewing" | "fixed";

/** #admin-reports: ปุ่มสถานะ ใหม่/กำลังดู/แก้แล้ว (บันทึกทันที แล้วโหลดรายการใหม่) */
export function ReportState({ t, id, state }: { t: UI["adminReports"]; id: string; state: State }) {
  const router = useRouter();
  const [cur, setCur] = useState<State>(state);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  async function set(s: State) {
    if (s === cur || busy) return;
    setBusy(true);
    setErr(false);
    try {
      await api(`/chat/api/admin/reports/${id}/state`, { method: "POST", body: JSON.stringify({ state: s }) });
      setCur(s);
      router.refresh();
    } catch {
      setErr(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="report-state" role="group" aria-label={t.setState} data-testid="report-state">
      {(["new", "reviewing", "fixed"] as const).map((s) => (
        <button key={s} type="button" className={`chip state-${s}${cur === s ? " on" : ""}`} aria-pressed={cur === s} disabled={busy} onClick={() => void set(s)} data-testid={`state-${s}`}>
          {t.states[s]}
        </button>
      ))}
      {err && <span className="err" role="alert">{t.failed}</span>}
    </div>
  );
}
