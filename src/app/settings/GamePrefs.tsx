"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

/** กำลังเล่น + เกมโปรด (ข้อมูลสมาชิกสำหรับอันดับเกม) */
export function GamePrefs({ u, catalog, playing, favorites }: { u: UI; catalog: { id: string; name: string }[]; playing: string | null; favorites: string[] }) {
  const [fav, setFav] = useState<string[]>(favorites);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="card stack">
      <label>
        {u.playingNow}
        <select
          defaultValue={playing ?? ""}
          onChange={async (e) => {
            await api("/api/me/playing", { method: "PUT", body: JSON.stringify({ game_id: e.target.value || null }) });
            setMsg(`${u.playingNow} ✓`);
          }}
        >
          <option value="">{u.notPlaying}</option>
          {catalog.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <div>
        <strong style={{ fontSize: 14 }}>{u.favoriteGames}</strong>
        <div className="inline" style={{ marginTop: 6 }}>
          {catalog.map((g) => {
            const on = fav.includes(g.id);
            return (
              <button
                key={g.id}
                type="button"
                className={on ? "btn-sm primary" : "btn-sm"}
                aria-pressed={on}
                disabled={!on && fav.length >= 5}
                onClick={async () => {
                  const next = on ? fav.filter((x) => x !== g.id) : [...fav, g.id];
                  setFav(next);
                  await api("/api/me/favorites", { method: "PUT", body: JSON.stringify({ game_ids: next }) });
                }}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      </div>
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
