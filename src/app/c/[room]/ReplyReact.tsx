"use client";
import { useEffect, useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import { Icon, IconButton, type IconName } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { quoteText } from "@/lib/reply-preview";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import type { ReplyPreview, Reactions } from "@/realtime/protocol";
import { clock } from "./Voice";

const ICON: Partial<Record<ReplyPreview["kind"], IconName>> = { photo: "image-plus", voice: "mic", file: "file-text", sticker: "smile", location: "map-pin", contact: "users" };

export interface QuoteRules {
  /** ผู้เยาว์ + ผู้เขียนต้นฉบับเป็นคนแปลกหน้า: ซ่อนลิงก์ + เบลอรูป (กติกาเดียวกับข้อความเต็ม) */
  guard: boolean;
  /** ไฟล์จากคนแปลกหน้าถูกซ่อน = ไม่บอกชื่อไฟล์ */
  hideFile: boolean;
  src: (key: string) => string;
  sticker: (id: string) => string | undefined;
  deletedText: string;
}

/** ตัวอย่างต้นฉบับ (#msg-reply) — ใช้ทั้งในฟองและแถบเหนือช่องพิมพ์ */
export function Quote({ u, p, name, rules }: { u: UI; p: ReplyPreview; name: string; rules: QuoteRules }) {
  const text = quoteText(p, rules, u.linkHidden);
  const label = p.kind === "text" ? null : p.kind === "voice" ? `${u.msgReply.voice} ${clock(p.dur ?? 0)}` : u.msgReply[p.kind];
  const thumb = p.kind === "photo" && p.key ? rules.src(p.key) : p.kind === "sticker" && p.sticker_id ? rules.sticker(p.sticker_id) : undefined;
  return (
    <>
      <span className="quote-body">
        {p.author_id && <strong className="quote-name">{name}</strong>}
        <span className="quote-text">
          {p.deleted ? (
            <em>{rules.deletedText}</em>
          ) : (
            <>
              {label && <Icon name={ICON[p.kind]!} size={14} />} {text ?? label}
            </>
          )}
        </span>
      </span>
      {thumb && !p.deleted && <img className={rules.guard && p.kind === "photo" ? "quote-img blur" : "quote-img"} src={thumb} alt="" loading="lazy" />}
    </>
  );
}

/** แถบ "กำลังตอบกลับ …" เหนือช่องพิมพ์ */
export function ReplyBar({ u, p, name, rules, onCancel }: { u: UI; p: ReplyPreview; name: string; rules: QuoteRules; onCancel: () => void }) {
  return (
    <div className="reply-bar" role="status" data-testid="reply-bar">
      <div className="quote" aria-label={u.msgReply.to.replace("{name}", () => name)}>
        <Quote u={u} p={p} name={name} rules={rules} />
      </div>
      <IconButton name="x" label={u.msgReply.cancel} onClick={onCancel} />
    </div>
  );
}

/** ยอดรวมใต้ฟอง → แตะดูว่าใครกด */
export function ReactPill({ u, r, onOpen }: { u: UI; r: Reactions; onOpen: () => void }) {
  if (!r.n) return null;
  return (
    <button type="button" className="react-pill" data-testid="react-pill" aria-haspopup="dialog" aria-label={u.react.count.replace("{n}", String(r.n)).replace("{e}", r.top.join(" "))} onClick={(e) => (e.stopPropagation(), onOpen())}>
      <span className={r.me ? "in me" : "in"}>
        {r.top.map((e) => (
          <span key={e}>{e}</span>
        ))}
        {r.n > 1 && <span className="n">{r.n}</span>}
      </span>
    </button>
  );
}

type Who = { id: string; username: string | null; display_name: string | null; avatar_url: string | null; emoji: string };

/** ใครกดอะไร (ดึงสด · server ตัดคนที่บล็อกกัน) · แตะแถวของตัวเอง = เอาออก */
export function ReactSheet({ u, room, id, me, version, onRemove, onClose }: { u: UI; room: string; id: string; me: string; version: string; onRemove: () => void; onClose: () => void }) {
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  const [who, setWho] = useState<Who[] | null | "failed">(null);
  useEffect(() => {
    let gone = false;
    api<{ people: Who[] }>(`/chat/api/rooms/${encodeURIComponent(room)}/messages/${encodeURIComponent(id)}/reactions`)
      .then((r) => !gone && setWho(r.people))
      .catch(() => !gone && setWho("failed"));
    return () => {
      gone = true;
    };
  }, [room, id, version]);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.react.title} onClick={onClose}>
      <div className="card stack sheet-panel react-sheet" data-testid="react-sheet" onClick={(e) => e.stopPropagation()}>
        <strong>{u.react.title}</strong>
        {who === null ? (
          <p className="help">{u.react.loading}</p>
        ) : who === "failed" ? (
          <p className="err" role="alert">{u.react.failed}</p>
        ) : who.length === 0 ? (
          <p className="help">{u.react.none}</p>
        ) : (
          <ul className="react-who">
            {who.map((p) => {
              const name = p.id === me ? u.you : nameOf(p, p.id.slice(0, 6));
              const row = (
                <>
                  <Avatar name={name} src={p.avatar_url} />
                  <span className="grow">
                    {name}
                    {p.id === me && <span className="help"> · {u.react.remove}</span>}
                  </span>
                  <span className="big">{p.emoji}</span>
                </>
              );
              return <li key={p.id}>{p.id === me ? <button type="button" className="sheet-item" onClick={onRemove}>{row}</button> : <div className="sheet-item static">{row}</div>}</li>;
            })}
          </ul>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" autoFocus onClick={onClose}>
            {u.fwd.close}
          </button>
        </div>
      </div>
    </div>
  );
}
