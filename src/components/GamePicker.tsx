"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import type { PickerGame } from "@/server/services/games";
import { useEscape } from "@/lib/use-escape";
import { Icon } from "./Icon";
import { LUMIVARA_ALT, LUMIVARA_ID, lumivaraIcon } from "@/lib/game-art";

type Catalog = { games: PickerGame[]; affiliates: string[]; popular: string[] };
const GROUPS = ["moba", "fps", "br", "rpg", "sports", "strategy", "casual", "other"] as const;

// แคชในหน้า (เปิดตัวเลือกซ้ำไม่ยิงคำขอใหม่)
const cache = new Map<string, Promise<Catalog>>();
function loadCatalog(zone: string): Promise<Catalog> {
  if (!cache.has(zone)) {
    cache.set(
      zone,
      fetch(`/api/games/picker?zone=${encodeURIComponent(zone)}`).then((r) => {
        if (!r.ok) throw new Error("load");
        return r.json() as Promise<Catalog>;
      }),
    );
    cache.get(zone)!.catch(() => cache.delete(zone));
  }
  return cache.get(zone)!;
}

/** ไอคอนเกม = ตัวอักษร + สีตามแนวเกม (ไม่โหลดรูปจากโดเมนอื่น → IP ผู้ใช้ไม่หลุด) */
function GameTile({ g }: { g: Pick<PickerGame, "id" | "name" | "group"> }) {
  if (g.id === LUMIVARA_ID) return <img className="gp-tile" src={lumivaraIcon(36)} alt={LUMIVARA_ALT} width={36} height={36} />;
  const letters = g.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?";
  return (
    <span className={`gp-tile gp-${g.group}`} aria-hidden>
      {letters}
    </span>
  );
}

/**
 * ตัวเลือกเกมชุดเดียวทั้งแอป (#esport-games-picker): เกมโปรด (≤5) · กำลังเล่น (1) · ผูกเซิร์ฟเวอร์กับเกม (1)
 * ช่องค้นหา (ชื่อเต็ม/ชื่อย่อ) · ที่เลือกแล้วเป็นชิป ✕ · เกมในเครือ → ยอดนิยมในโซน → ตามแนว (พับได้) → ทั้งหมด A–Z
 * มือถือ = แผ่นล่าง · คอม = dialog
 */
export function GamePicker({
  u,
  zone,
  value,
  names,
  max,
  label,
  emptyText,
  onChange,
}: {
  u: UI;
  zone: string;
  value: string[];
  /** ชื่อเกมที่เลือกอยู่ (แสดงก่อนโหลดแคตตาล็อก) */
  names: Record<string, string>;
  max: number;
  label: string;
  emptyText?: string;
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<Catalog | null>(null);
  const [err, setErr] = useState(false);
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement | null>(null);
  useEscape(open, () => setOpen(false));
  useEffect(() => {
    if (!open || cat) return;
    loadCatalog(zone).then(setCat, () => setErr(true));
  }, [open, cat, zone]);
  useEffect(() => {
    if (open) search.current?.focus();
  }, [open]);

  const byId = useMemo(() => new Map((cat?.games ?? []).map((g) => [g.id, g] as const)), [cat]);
  const nameOf = (id: string) => byId.get(id)?.name ?? names[id] ?? id;
  const single = max === 1;
  const toggle = (id: string) => {
    if (value.includes(id)) return onChange(value.filter((x) => x !== id));
    if (single) {
      onChange([id]);
      setOpen(false);
      return;
    }
    if (value.length >= max) return;
    onChange([...value, id]);
  };

  const term = q.trim().toLowerCase();
  const list = (ids: string[]) => ids.map((id) => byId.get(id)).filter((g): g is PickerGame => !!g);
  const row = (g: PickerGame) => {
    const on = value.includes(g.id);
    return (
      <li key={g.id}>
        <button type="button" className={on ? "gp-row on" : "gp-row"} aria-pressed={on} disabled={!on && !single && value.length >= max} onClick={() => toggle(g.id)}>
          <GameTile g={g} />
          <span className="grow">{g.name}</span>
          {on && <Icon name="check" size={20} />}
        </button>
      </li>
    );
  };

  return (
    <div className="gp">
      <div className="gp-chips">
        {value.length === 0 && emptyText && <span className="help">{emptyText}</span>}
        {value.map((id) => (
          <span key={id} className="gp-chip">
            <span>{nameOf(id)}</span>
            <button type="button" aria-label={`${u.removeItem} ${nameOf(id)}`} title={u.removeItem} onClick={() => onChange(value.filter((x) => x !== id))}>
              <Icon name="x" size={16} />
            </button>
          </span>
        ))}
        <button type="button" className="btn-sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name={value.length && single ? "square-pen" : "plus"} size={18} /> {value.length && single ? u.changeGame : label}
        </button>
      </div>
      {open && (
        <div className="gp-sheet" role="dialog" aria-modal="true" aria-label={label} onClick={() => setOpen(false)}>
          <div className="gp-panel" onClick={(e) => e.stopPropagation()}>
            <div className="gp-head">
              <strong className="grow">{label}</strong>
              {!single && <span className="help">{u.gameLimit.replace("{n}", String(max))} · {value.length}/{max}</span>}
              <button type="button" className="btn-sm primary" onClick={() => setOpen(false)}>{u.done}</button>
            </div>
            <input ref={search} className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={u.gameSearch} aria-label={u.gameSearch} />
            {value.length > 0 && (
              <div className="gp-chips">
                {value.map((id) => (
                  <span key={id} className="gp-chip">
                    <span>{nameOf(id)}</span>
                    <button type="button" aria-label={`${u.removeItem} ${nameOf(id)}`} title={u.removeItem} onClick={() => onChange(value.filter((x) => x !== id))}>
                      <Icon name="x" size={16} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="gp-body">
              {err && <p className="err">{u.error}</p>}
              {!cat && !err && <p className="help">…</p>}
              {cat && term && (
                <ul className="gp-list">
                  {cat.games.filter((g) => g.q.includes(term)).slice(0, 60).map(row)}
                  {!cat.games.some((g) => g.q.includes(term)) && <li className="help">{u.noMatches}</li>}
                </ul>
              )}
              {cat && !term && (
                <>
                  {cat.affiliates.length > 0 && (
                    <section>
                      <h3 className="section-title">{u.affiliateSection}</h3>
                      <ul className="gp-list">{list(cat.affiliates).map(row)}</ul>
                    </section>
                  )}
                  {cat.popular.length > 0 && (
                    <section>
                      <h3 className="section-title">{u.popularSection}</h3>
                      <ul className="gp-list">{list(cat.popular).map(row)}</ul>
                    </section>
                  )}
                  <h3 className="section-title">{u.genreSection}</h3>
                  {GROUPS.map((gr) => {
                    const gs = cat.games.filter((g) => g.group === gr && !g.affiliate);
                    if (!gs.length) return null;
                    return (
                      <details key={gr} className="gp-group">
                        <summary>
                          <span className={`gp-dot gp-${gr}`} aria-hidden /> {u.genreNames[gr]} <span className="help">({gs.length})</span>
                        </summary>
                        <ul className="gp-list">{gs.map(row)}</ul>
                      </details>
                    );
                  })}
                  <details className="gp-group">
                    <summary>{u.allGamesAZ} <span className="help">({cat.games.length})</span></summary>
                    <ul className="gp-list">{[...cat.games].sort((a, b) => a.name.localeCompare(b.name)).map(row)}</ul>
                  </details>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
