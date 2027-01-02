"use client";
import { useState } from "react";
import { Quote } from "@/app/c/[room]/ReplyReact";
import { Icon, IconButton } from "@/components/Icon";
import { L } from "@/components/L";
import { Pic3d } from "@/components/Pic3d";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import type { StarItem, StarPage } from "@/server/services/stars";

export function StarredClient({ u, first, locale, deletedText, capability }: { u: UI; first: StarPage; locale: string; deletedText: string; capability: boolean }) {
  const t = u.msgStar;
  const [items, setItems] = useState(first.items);
  const [next, setNext] = useState(first.next);
  const [partial, setPartial] = useState(first.partial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const src = (k: string) => (capability ? `/chat/m/${k.split("/").pop()}` : `/chat/api/media/${k}`);

  const more = async () => {
    setBusy(true);
    setNote("");
    try {
      const p = await api<StarPage>(`/chat/api/stars?before=${next}`);
      setItems((x) => [...x, ...p.items]);
      setNext(p.next);
      setPartial((x) => x || p.partial);
    } catch {
      setNote(t.failed);
    }
    setBusy(false);
  };
  const drop = async (s: StarItem) => {
    try {
      await api(`/chat/api/rooms/${encodeURIComponent(s.room)}/messages/${encodeURIComponent(s.preview.id)}/star`, { method: "PUT", body: JSON.stringify({ starred: false }) });
      setItems((x) => x.filter((y) => y !== s));
      setNote(t.removed);
    } catch {
      setNote(t.failed);
    }
  };

  return (
    <section className="stack">
      <p className="help" role="status" style={{ margin: 0 }}>{note || (partial ? t.partial : items.length ? t.note : "")}</p>
      {!items.length && !next && (
        <div className="card stack empty" data-testid="stars-empty">
          <Pic3d name="empty-star" width={126} />
          <strong>{t.empty}</strong>
          <p className="help" style={{ margin: 0 }}>{t.hint}</p>
          <L href="/home" className="btn btn-primary" data-testid="stars-to-chats"><Icon name="message-circle" size={20} /> {u.goChats}</L>
        </div>
      )}
      <ul className="star-list">
        {items.map((s) => {
          const name = s.mine ? u.you : (s.author ?? "?");
          return (
            <li key={`${s.room}/${s.preview.id}`} data-testid="star-row">
              <L href={`/c/${encodeURIComponent(s.room)}?at=${s.preview.seq}&m=${encodeURIComponent(s.preview.id)}`} prefetch={false}>
                <span className="star-meta">
                  <strong>{s.room_title}</strong>
                  <time className="help" dateTime={new Date(s.created_at).toISOString()} suppressHydrationWarning>
                    {new Date(s.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", year: "2-digit" })}
                  </time>
                </span>
                <span className="quote">
                  <Quote u={u} p={s.preview} name={name} rules={{ guard: s.guard, hideFile: s.hide_file, src, sticker: () => undefined, deletedText }} />
                </span>
              </L>
              <IconButton name="x" label={`${t.unstar}: ${name}`} onClick={() => void drop(s)} data-testid="star-remove" />
            </li>
          );
        })}
      </ul>
      {next && (
        <button type="button" className="btn" disabled={busy} onClick={more} data-testid="stars-more">
          {t.more}
        </button>
      )}
    </section>
  );
}
