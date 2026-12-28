"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { useEscape } from "@/lib/use-escape";
import type { IconName } from "@/lib/icon-data";
import { Icon } from "./Icon";

const REASONS = ["spam", "harassment", "hate", "sexual", "minor_safety", "violence", "scam", "other"] as const;

/** ปุ่มรายงาน (ข้อความ/ผู้ใช้/เซิร์ฟเวอร์) — ฟอร์มสั้นในหน้าเดียว */
export function ReportButton({
  u,
  targetType,
  targetId,
  room,
  small,
  icon,
}: {
  u: UI;
  targetType: "message" | "user" | "server" | "lfg" | "post";
  targetId: string;
  room?: string;
  small?: boolean;
  /** ไอคอนหน้าคำ (แผ่นตัวเลือกข้อความ #msg-forward-fix1) */
  icon?: IconName;
}) {
  const [open, setOpen] = useState(false);
  useEscape(open, () => setOpen(false));
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [reason, setReason] = useState<string>("spam");
  const [details, setDetails] = useState("");
  if (state === "sent") return <span className="help">{u.reportSent}</span>;
  if (!open)
    return (
      <button type="button" className={small ? undefined : "btn-sm danger"} onClick={() => setOpen(true)}>
        {icon && <Icon name={icon} size={20} />}
        {u.report}
      </button>
    );
  return (
    <form
      className="stack card"
      style={{ padding: 12 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setState("busy");
        try {
          await api("/chat/api/reports", { method: "POST", body: JSON.stringify({ target_type: targetType, target_id: targetId, room, reason, details: details || null }) });
          setState("sent");
        } catch {
          setState("error");
        }
      }}
    >
      <label>
        {u.reason}
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          {REASONS.map((r) => (
            <option key={r} value={r}>{u.reasons[r]}</option>
          ))}
        </select>
      </label>
      <label>
        {u.details}
        <input value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} />
      </label>
      <div className="inline">
        <button className="btn-sm primary" disabled={state === "busy"}>{u.report}</button>
        <button type="button" className="btn-sm" onClick={() => setOpen(false)}>{u.cancel}</button>
      </div>
      {state === "error" && <p className="err">{u.error}</p>}
    </form>
  );
}
