"use client";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { chatGo } from "@/lib/chat-go";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";

export type ToGroup = { kind: "open"; room: string } | { kind: "group"; name: string } | { kind: "dm"; peer: string };

/** #server-to-group: แถบเดียวในห้องเซิร์ฟเวอร์เดิม — เจ้าของเปลี่ยนเป็นกลุ่ม (3–10 คน) / เปิดแชทส่วนตัว (2 คน) · สมาชิกเห็นลิงก์ไปกลุ่มใหม่ */
export function ToGroupBar({ u, serverId, offer }: { u: UI; serverId: string; offer: ToGroup }) {
  const t = u.toGroup;
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (offer.kind === "open")
    return (
      <section className="to-group" aria-label={t.open} data-testid="to-group">
        <span>{t.open}</span>
        <L href={`/c/${encodeURIComponent(offer.room)}`} className="btn-sm" data-testid="to-group-open">
          <Icon name="users" size={18} /> {t.go}
        </L>
      </section>
    );
  const dm = offer.kind === "dm";
  const openDm = async () => {
    if (offer.kind !== "dm") return;
    setBusy(true);
    setErr(null);
    try {
      const { id } = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: offer.peer }) });
      chatGo(`/c/${encodeURIComponent(`dm:${id}`)}`);
    } catch (e) {
      setErr(e instanceof Error && e.message === "dm_not_allowed" ? t.dmBlocked : u.error);
      setBusy(false);
    }
  };
  return (
    <section className="to-group" aria-label={dm ? t.dmOffer : t.offer} data-testid="to-group">
      <span>{dm ? t.dmOffer : t.offer}</span>
      <button type="button" className="btn-sm" disabled={busy} aria-haspopup={dm ? undefined : "dialog"} onClick={dm ? () => void openDm() : () => setAsk(true)} data-testid="to-group-btn">
        <Icon name={dm ? "message-circle" : "users"} size={18} /> {dm ? t.dm : t.convert}
      </button>
      {err && <p className="err" role="alert">{err}</p>}
      {ask && offer.kind === "group" && <Confirm u={u} serverId={serverId} name={offer.name} onClose={() => setAsk(false)} />}
    </section>
  );
}

function Confirm({ u, serverId, name, onClose }: { u: UI; serverId: string; name: string; onClose: () => void }) {
  const t = u.toGroup;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { id } = await api<{ id: string }>(`/chat/api/servers/${serverId}/to-group`, { method: "POST" });
      chatGo(`/c/${encodeURIComponent(`dm:${id}`)}`);
    } catch (e) {
      const c = e instanceof Error ? e.message : "";
      setErr(c === "to_group_blocked" ? "blocked" : c === "group_size_invalid" ? "size" : c === "daily_limit" ? "daily" : "other");
      setBusy(false);
    }
  };
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={t.convert} onClick={onClose}>
      <div className="card stack sheet-panel" data-testid="to-group-sheet" onClick={(e) => e.stopPropagation()}>
        <strong>{t.convert}</strong>
        <ul className="to-group-points">
          <li>{t.name.replace("{name}", () => name)}</li>
          <li>{t.keep}</li>
          <li>{t.one}</li>
        </ul>
        {err && <p className="err" role="alert" style={{ margin: "0 0 12px" }}>{err === "blocked" ? t.blocked : err === "size" ? t.size : err === "daily" ? u.groupErrors.daily_limit : u.error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>{u.cancel}</button>
          {err === "blocked" ? (
            <L href="/new/group" className="btn btn-primary" data-testid="to-group-manual">{u.createGroup}</L>
          ) : (
            <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => void go()} data-testid="to-group-confirm">{t.confirm}</button>
          )}
        </div>
      </div>
    </div>
  );
}
