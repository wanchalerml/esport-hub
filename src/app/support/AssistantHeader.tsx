"use client";
/** หัวแชทผู้ช่วย (#esport-ai-media ข้อ 3): แตะชื่อ = แก้ชื่อได้ทันที (นอกจากหน้า Settings) · ปุ่มวิดีโอคอลกับผู้ช่วย */
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { VIDEO_ICON } from "@/lib/icon-style";

export const CALL_EVENT = "arena:assistant-call";

export function AssistantTitle({ u, name: initial }: { u: UI; name: string }) {
  const [name, setName] = useState(initial);
  const [edit, setEdit] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (edit === null) {
    return (
      <button type="button" className="asst-title" onClick={() => (setErr(null), setEdit(name))} title={u.sup.rename} aria-label={`${name} · ${u.sup.rename}`} data-testid="asst-title">
        <span className="asst-name">{name}</span>
        <span className="asst-sub">· {u.sup.title}</span>
        <Icon name="square-pen" size={14} />
      </button>
    );
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ name: string }>("/chat/api/assistant/name", { method: "PUT", body: JSON.stringify({ name: edit }) });
      setName(r.name);
      setEdit(null);
    } catch (x) {
      const code = x instanceof Error ? x.message : "";
      setErr(u.asst.errors[code as keyof typeof u.asst.errors] ?? code);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="asst-rename" onSubmit={save} data-testid="asst-rename">
      <input value={edit} onChange={(e) => setEdit(e.target.value)} maxLength={20} aria-label={u.asst.nameLabel} autoFocus onKeyDown={(e) => e.key === "Escape" && setEdit(null)} />
      <button className="ibtn ibtn-accent" type="submit" disabled={busy} aria-label={u.sup.renameSave} title={u.sup.renameSave}>
        <Icon name="check" />
      </button>
      {err && <span className="err asst-rename-err" role="alert">{err}</span>}
    </form>
  );
}

export function AssistantCallButton({ u }: { u: UI }) {
  return (
    <button type="button" className="ibtn" aria-label={u.sup.call.start} title={u.sup.call.start} data-testid="asst-call" onClick={() => window.dispatchEvent(new Event(CALL_EVENT))}>
      <Icon name={VIDEO_ICON} />
    </button>
  );
}
