"use client";
/**
 * #contact-card (issue #206 PR B): การ์ดคอนแทค = โปรไฟล์ใน AaiixZ (ไม่มีเบอร์/อีเมล)
 * - ข้อมูลดึงสดด้วย ห้อง + id ข้อความ (server อ่าน user id จาก DO) · ไม่พบ/บล็อก/เจ้าของไม่ยอมแล้ว = "ไม่พบผู้ใช้นี้" ไม่บอกเหตุผล
 * - เพิ่มเพื่อน = ทางขอเป็นเพื่อนเดิมทุกกติกา · แชท = เปิด DM ตามกติกาเดิม
 * - ContactPicker: เลือกตัวเองหรือเพื่อน (ครั้งละ 1 คน) · คนที่ส่งไม่ได้ขึ้นจาง "ให้เขาส่งคอนแทคเอง"
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";

type Card =
  | { state: "ok"; user: { id: string; username: string | null; display_name: string | null; avatar_url: string | null }; relation: "self" | "friends" | "pending_out" | "pending_in" | "can_request" }
  | { state: "gone" };

const cache = new Map<string, Promise<Card>>();
const keyOf = (room: string, id: string) => `${room}|${id}`;
function load(room: string, id: string, fresh = false): Promise<Card> {
  const k = keyOf(room, id);
  if (fresh || !cache.has(k)) {
    const p = api<Card>(`/chat/api/rooms/${encodeURIComponent(room)}/messages/${encodeURIComponent(id)}/contact`).catch(() => ({ state: "gone" }) as Card);
    cache.set(k, p);
  }
  return cache.get(k)!;
}

export function ContactCard({ u, room, id }: { u: UI; room: string; id: string }) {
  const [card, setCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void load(room, id).then((c) => !gone && setCard(c));
    return () => {
      gone = true;
    };
  }, [room, id]);
  if (!card) return <div className="contact-card loading" data-testid="contact-card" aria-busy="true"><span className="help">{u.contact.loading}</span></div>;
  if (card.state === "gone")
    return (
      <div className="contact-card gone" data-testid="contact-card" data-state="gone">
        <Icon name="users" size={22} />
        <span className="help">{u.contact.notFound}</span>
      </div>
    );
  const name = card.user.display_name || (card.user.username ? `@${card.user.username}` : "?");
  const add = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ status: string; threadId?: string }>(`/chat/api/rooms/${encodeURIComponent(room)}/messages/${encodeURIComponent(id)}/contact/add`, { method: "POST" });
      if (r.threadId) window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`);
      else setCard(await load(room, id, true));
    } catch (e) {
      setErr(u.friendErrors[e instanceof Error ? e.message : ""] ?? u.error);
    } finally {
      setBusy(false);
    }
  };
  const chat = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/chat/api/dms", { method: "POST", body: JSON.stringify({ user_id: card.user.id }) });
      window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.id}`)}`);
    } catch (e) {
      setErr(e instanceof Error && e.message === "dm_not_allowed" ? u.dmNotAllowed : u.error);
      setBusy(false);
    }
  };
  return (
    <div className="contact-card" data-testid="contact-card" data-state="ok" onClick={(e) => e.stopPropagation()}>
      <div className="contact-head">
        <Avatar name={name} src={card.user.avatar_url} size={44} />
        <div className="grow contact-name">
          <strong>{name}</strong>
          {card.user.username && card.user.display_name && <span className="help">@{card.user.username}</span>}
        </div>
      </div>
      <div className="contact-actions">
        <L href={`/u/${card.user.id}`} className="btn-sm">{u.contact.viewProfile}</L>
        {card.relation === "friends" && (
          <button type="button" className="btn-sm primary" disabled={busy} onClick={() => void chat()}>
            {u.contact.chat}
          </button>
        )}
        {(card.relation === "can_request" || card.relation === "pending_in") && (
          <button type="button" className="btn-sm primary" disabled={busy} onClick={() => void add()}>
            <Icon name="user-plus" size={16} /> {card.relation === "pending_in" ? u.friendAccept : u.addFriend}
          </button>
        )}
        {card.relation === "pending_out" && <span className="help">{u.contact.requested}</span>}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

type Pick = { id: string; username: string | null; display_name: string | null; avatar_url: string | null; self: boolean; shareable: boolean };

/** แผ่นเลือกคอนแทค (ปุ่ม + ในห้อง) → ส่งเข้าห้องนี้ */
export function ContactPicker({ u, room, onClose, onSent }: { u: UI; room: string; onClose: () => void; onSent: () => void }) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const [list, setList] = useState<Pick[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nonce = useRef(new Map<string, string>());
  useEffect(() => {
    let gone = false;
    api<{ contacts: Pick[] }>("/chat/api/contacts/shareable")
      .then((r) => !gone && setList(r.contacts))
      .catch(() => !gone && setList([]));
    return () => {
      gone = true;
    };
  }, []);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^@/, "");
    return (list ?? []).filter((c) => !t || c.self || (c.display_name ?? "").toLowerCase().includes(t) || (c.username ?? "").toLowerCase().includes(t));
  }, [list, q]);
  const why = (code: string) => (u.fwd.errors as Record<string, string>)[code] ?? u.fwd.errors.generic;
  async function send(c: Pick) {
    if (!nonce.current.has(c.id)) nonce.current.set(c.id, crypto.randomUUID());
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ results: ({ ok: true } | { ok: false; error: string })[] }>("/chat/api/contacts/share", {
        method: "POST",
        body: JSON.stringify({ contact_id: c.id, to: [{ room, nonce: nonce.current.get(c.id) }] }),
      });
      const res = r.results[0];
      if (res && !res.ok) setErr(why(res.error));
      else onSent();
    } catch (e) {
      setErr(why(e instanceof Error ? e.message : "generic"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.contact.title} onClick={onClose}>
      <div className="card stack sheet-panel contact-picker" data-testid="contact-picker" onClick={(e) => e.stopPropagation()}>
        <strong>{u.contact.title}</strong>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.contact.search} aria-label={u.contact.search} />
        {list === null ? (
          <p className="help">{u.contact.loading}</p>
        ) : (
          <ul className="contact-list">
            {shown.map((c) => {
              const name = c.self ? `${c.display_name || `@${c.username ?? ""}`} · ${u.contact.me}` : c.display_name || `@${c.username ?? ""}`;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className="contact-row"
                    data-contact={c.id}
                    aria-disabled={!c.shareable}
                    disabled={busy}
                    onClick={() => (c.shareable ? void send(c) : setErr(u.contact.askThem))}
                  >
                    <Avatar name={name} src={c.avatar_url} size={36} />
                    <span className="grow contact-row-text">
                      <span>{name}</span>
                      {!c.shareable && <span className="help">{u.contact.askThem}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
            {list.length <= 1 && <li className="help">{u.contact.empty}</li>}
          </ul>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={onClose}>
            {u.contact.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
