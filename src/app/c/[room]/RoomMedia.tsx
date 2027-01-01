"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExtLink } from "@/components/ExtLink";
import { Icon, IconButton } from "@/components/Icon";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { extLink } from "@/lib/ext-link";
import { useBackLayer } from "@/lib/use-back-layer";
import { useEscape } from "@/lib/use-escape";
import type { MediaItem, MediaKind, MediaPage } from "@/realtime/protocol";
import { fmtSize } from "./Files";

const KINDS: MediaKind[] = ["photo", "file", "link"];
type Tab = { items: MediaItem[]; next: number | null };

/** #room-media (issue #208 PR 2): รูป/ไฟล์/ลิงก์ของห้อง แยกตามเดือน ใหม่ก่อน · แตะ = ไปที่ข้อความ */
export function RoomMedia({ u, room, locale, who, src, revealed, removed, linkSafe, onAskLink, onGo, onClose }: {
  u: UI;
  room: string;
  locale: string;
  who: (id: string) => string;
  src: (key: string) => string;
  /** รูปที่ผู้เยาว์แตะเปิดแล้วในห้อง = ไม่เบลอซ้ำ */
  revealed: ReadonlySet<string>;
  /** ข้อความที่เพิ่งถูกลบระหว่างเปิดหน้านี้ */
  removed: string | null;
  /** #links-tap-outside: คนส่งนี้เปิดลิงก์ได้ทันทีไหม · ไม่ = ถามก่อน */
  linkSafe: (author: string) => boolean;
  onAskLink: (raw: string) => void;
  onGo: (m: { id: string; seq: number }) => void;
  onClose: () => void;
}) {
  const t = u.roomMedia;
  const [kind, setKind] = useState<MediaKind>("photo");
  const [tabs, setTabs] = useState<Partial<Record<MediaKind, Tab>>>({});
  const [state, setState] = useState<"busy" | "idle" | "error">("busy");
  const turn = useRef(0);
  const box = useRef<HTMLDivElement | null>(null);
  const dead = useRef(new Set<string>());
  if (removed) dead.current.add(removed);
  useBackLayer(true, onClose);
  useEscape(true, onClose);
  useEffect(() => box.current?.focus(), []);

  const load = useCallback(
    async (k: MediaKind, before: number | null) => {
      const my = ++turn.current;
      setState("busy");
      try {
        const p = await api<MediaPage>(`/chat/api/rooms/${encodeURIComponent(room)}/shared?kind=${k}${before ? `&before=${before}` : ""}`);
        setTabs((x) => ({ ...x, [k]: { items: before ? [...(x[k]?.items ?? []).filter((i) => i.seq >= before), ...p.items] : p.items, next: p.next } }));
        if (my === turn.current) setState("idle");
      } catch {
        if (my === turn.current) setState("error");
      }
    },
    [room],
  );
  useEffect(() => {
    if (!tabs[kind]) return void load(kind, null);
    turn.current++;
    setState("idle");
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const tab = tabs[kind];
  const items = (tab?.items ?? []).filter((i) => !dead.current.has(i.id));
  const months: { name: string; items: MediaItem[] }[] = [];
  for (const i of items) {
    const name = new Date(i.created_at).toLocaleDateString(locale, { month: "long", year: "numeric" });
    if (months.at(-1)?.name === name) months.at(-1)!.items.push(i);
    else months.push({ name, items: [i] });
  }
  const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
  const label = (i: MediaItem) => t.go.replace("{name}", () => who(i.author_id)).replace("{date}", () => day(i.created_at));
  const none = { photo: t.nonePhoto, file: t.noneFile, link: t.noneLink }[kind];
  const pick = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = KINDS[(KINDS.indexOf(kind) + step + KINDS.length) % KINDS.length];
    setKind(next);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`#media-tab-${next}`)?.focus();
  };

  return (
    <div ref={box} className="media-sheet" role="dialog" aria-modal="true" aria-label={t.title} tabIndex={-1} data-testid="room-media">
      <div className="media-top">
        <h2>{t.title}</h2>
        <IconButton name="x" label={u.fwd.close} onClick={onClose} data-testid="media-close" />
      </div>
      <div className="media-tabs" role="tablist" aria-label={t.title} onKeyDown={pick}>
        {KINDS.map((k) => (
          <button key={k} id={`media-tab-${k}`} type="button" role="tab" aria-selected={k === kind} aria-controls="media-panel" tabIndex={k === kind ? 0 : -1} onClick={() => setKind(k)} data-testid={`media-${k}`}>
            {t[k]}
          </button>
        ))}
      </div>
      <div key={kind} id="media-panel" className="media-body" role="tabpanel" aria-labelledby={`media-tab-${kind}`}>
        {months.map((m) => (
          <section key={m.name}>
            <h3>{m.name}</h3>
            {kind === "photo" ? (
              <ul className="media-grid">
                {m.items.flatMap((i) =>
                  (i.photos ?? []).map((k) => (
                    <li key={k}>
                      <Tile src={src(k)} blur={!!i.guard && !revealed.has(k)} label={label(i)} gone={t.photoGone} onClick={() => onGo(i)} />
                    </li>
                  )),
                )}
              </ul>
            ) : (
              <ul className="media-rows">
                {m.items.flatMap((i) => {
                  const meta = `${who(i.author_id)} · ${day(i.created_at)}`;
                  const row = (key: string, icon: "file" | "file-x" | "link", name: string, extra = "", open: React.ReactNode = null) => (
                    <li key={`${i.id}/${key}`} data-testid="media-item">
                      <button type="button" className="media-row" title={label(i)} onClick={() => onGo(i)}>
                        <Icon name={icon} size={24} />
                        <span>
                          <span className="media-name">{name}</span>
                          <span className="help">{meta}{extra}</span>
                        </span>
                      </button>
                      {open}
                    </li>
                  );
                  if (kind === "file") {
                    if (!i.files) return [row("hidden", "file-x", u.fileHiddenStranger)];
                    return i.files.map((f) => {
                      const gone = f.gone || f.expires_at <= Date.now();
                      return row(f.key, gone ? "file-x" : "file", f.name, ` · ${gone ? t.fileGone : `${f.ext.toUpperCase()} · ${fmtSize(f.size)}`}`);
                    });
                  }
                  if (!i.links) return [row("hidden", "link", u.linkHidden)];
                  return i.links.map((l) =>
                    row(l, "link", extLink(l)?.label ?? l, "", (
                      <ExtLink className="ibtn ibtn-glass" raw={l} onAsk={linkSafe(i.author_id) && !extLink(l)?.tricky ? undefined : onAskLink} aria-label={`${t.open} ${extLink(l)?.label ?? l}`} title={t.open}>
                        <Icon name="external-link" />
                      </ExtLink>
                    )),
                  );
                })}
              </ul>
            )}
          </section>
        ))}
        <p className="help" role="status">{state === "busy" ? t.loading : state === "error" ? t.failed : tab && !items.length && !tab.next ? none : ""}</p>
        {state === "error" && <button type="button" className="btn" onClick={() => void load(kind, tab?.next ?? null)}>{t.retry}</button>}
        {state === "idle" && tab?.next && <button type="button" className="btn" onClick={() => void load(kind, tab.next)} data-testid="media-more">{t.more}</button>}
      </div>
    </div>
  );
}

function Tile({ src, blur, label, gone, onClick }: { src: string; blur: boolean; label: string; gone: string; onClick: () => void }) {
  const [bad, setBad] = useState(false);
  return (
    <button type="button" className={blur ? "blur" : undefined} aria-label={bad ? `${gone} · ${label}` : label} onClick={onClick} data-testid="media-item">
      {bad ? (
        <>
          <Icon name="image" size={22} />
          <span>{gone}</span>
        </>
      ) : (
        <img src={src} alt="" loading="lazy" onError={() => setBad(true)} />
      )}
    </button>
  );
}
