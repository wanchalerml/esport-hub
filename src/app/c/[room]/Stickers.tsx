"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import type { StickerPack } from "@/server/services/stickers";

export type Sticker = StickerPack["stickers"][number];
const RECENT_KEY = "stk-recent";
const RECENT_MAX = 16;
const LONG_PRESS_MS = 350;

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * สติกเกอร์ในข้อความ (#esport-anim-stickers): เริ่มเล่นเมื่อเลื่อนมาอยู่บนจอ (IntersectionObserver)
 * ไฟล์เล่น 3 รอบแล้วหยุดเอง · แตะเพื่อเล่นใหม่ · ลดการเคลื่อนไหว = ภาพนิ่ง
 */
export function StickerImg({ s, label }: { s: Sticker; label: string }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [play, setPlay] = useState(0); // 0 = ยังไม่เคยอยู่บนจอ (ภาพนิ่ง)
  useEffect(() => {
    if (!s.animated || reduced()) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setPlay(1);
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setPlay((p) => p || 1);
          io.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [s.animated]);
  if (!s.animated) return <img className="stk" src={s.url} alt={s.name} loading="lazy" />;
  // ?p=n = ไฟล์ static เดิม แต่ไทม์ไลน์ใหม่ (เล่นใหม่ตั้งแต่ต้น)
  const src = play ? `${s.url}?p=${play}` : s.still;
  return (
    <button
      ref={ref}
      type="button"
      className="stk-play"
      aria-label={`${s.name} · ${label}`}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        if (!reduced()) setPlay((p) => p + 1);
      }}
    >
      <img key={src} className="stk" src={src} alt={s.name} width={96} height={96} />
    </button>
  );
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
function pushRecent(id: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)));
  } catch {
    // ไม่มี storage = ไม่จำ
  }
}

/** ตัวเลือกสติกเกอร์: แท็บแพ็ก + ใช้ล่าสุด + ค้นหา 5 ภาษา · ภาพนิ่ง เล่นตัวอย่างตอน hover / กดค้าง */
export function StickerPicker({ u, packs, onPick }: { u: UI; packs: StickerPack[]; onPick: (s: Sticker) => void }) {
  const all = useMemo(() => new Map(packs.flatMap((p) => p.stickers.map((s) => [s.id, s] as const))), [packs]);
  const [recent, setRecent] = useState<string[]>([]);
  const [tab, setTab] = useState<string>(packs[0]?.id ?? "");
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const press = useRef<{ id: string; t: ReturnType<typeof setTimeout>; long: boolean } | null>(null);
  useEffect(() => {
    const r = readRecent().filter((id) => all.has(id));
    setRecent(r);
    if (r.length) setTab("recent");
  }, [all]);

  const term = q.trim().toLowerCase();
  const list: Sticker[] = term
    ? [...all.values()].filter((s) => s.keywords.includes(term))
    : tab === "recent"
      ? recent.map((id) => all.get(id)!).filter(Boolean)
      : (packs.find((p) => p.id === tab)?.stickers ?? []);
  const anim = !reduced();

  return (
    <div className="stk-picker">
      <input className="search stk-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.stickerSearch} aria-label={u.stickerSearch} />
      {!term && (
        <div className="stk-tabs" role="tablist">
          {recent.length > 0 && (
            <button type="button" role="tab" aria-selected={tab === "recent"} onClick={() => setTab("recent")}>
              {u.stickerRecent}
            </button>
          )}
          {packs.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={tab === p.id} onClick={() => setTab(p.id)}>
              <img src={p.stickers[0]?.still ?? p.stickers[0]?.url} alt="" width={24} height={24} />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="stk-grid" role="tabpanel">
        {list.length === 0 && <p className="help">{u.noMatches}</p>}
        {list.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-label={s.name}
            title={s.name}
            onPointerEnter={(e) => e.pointerType === "mouse" && anim && setPreview(s.id)}
            onPointerLeave={() => setPreview((p) => (p === s.id ? null : p))}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse" || !anim || !s.animated) return;
              const t = setTimeout(() => {
                if (press.current) press.current.long = true;
                setPreview(s.id);
              }, LONG_PRESS_MS);
              press.current = { id: s.id, t, long: false };
            }}
            onPointerUp={() => press.current && clearTimeout(press.current.t)}
            onPointerCancel={() => {
              if (press.current) clearTimeout(press.current.t);
              press.current = null;
              setPreview(null);
            }}
            onContextMenu={(e) => press.current?.long && e.preventDefault()}
            onClick={() => {
              // กดค้างเพื่อดูตัวอย่าง = ไม่ส่ง
              if (press.current?.long) {
                press.current = null;
                setPreview(null);
                return;
              }
              press.current = null;
              pushRecent(s.id);
              onPick(s);
            }}
          >
            <img src={preview === s.id && s.animated ? s.url : s.still} alt={s.name} loading="lazy" width={64} height={64} draggable={false} />
          </button>
        ))}
      </div>
    </div>
  );
}
