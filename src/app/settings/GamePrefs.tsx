"use client";
import { useState } from "react";
import { GamePicker } from "@/components/GamePicker";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

/** กำลังเล่น + เกมโปรด (ข้อมูลสมาชิกสำหรับอันดับเกม) — ตัวเลือกเกมชุดเดียวทั้งแอป (#esport-games-picker) */
export function GamePrefs({ u, zone, names, playing, favorites }: { u: UI; zone: string; names: Record<string, string>; playing: string | null; favorites: string[] }) {
  const [fav, setFav] = useState<string[]>(favorites);
  const [play, setPlay] = useState<string[]>(playing ? [playing] : []);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="card stack">
      <div>
        <strong style={{ fontSize: 14 }}>{u.playingNow}</strong>
        <div style={{ marginTop: 6 }}>
          <GamePicker
            u={u}
            zone={zone}
            value={play}
            names={names}
            max={1}
            label={u.pickGame}
            emptyText={u.notPlaying}
            onChange={async (ids) => {
              setPlay(ids);
              await api("/api/me/playing", { method: "PUT", body: JSON.stringify({ game_id: ids[0] ?? null }) });
              setMsg(`${u.playingNow} ✓`);
            }}
          />
        </div>
      </div>
      <div>
        <strong style={{ fontSize: 14 }}>{u.favoriteGames}</strong> <span className="help">{u.gameLimit.replace("{n}", "5")}</span>
        <div style={{ marginTop: 6 }}>
          <GamePicker
            u={u}
            zone={zone}
            value={fav}
            names={names}
            max={5}
            label={u.pickGame}
            onChange={async (ids) => {
              setFav(ids);
              await api("/api/me/favorites", { method: "PUT", body: JSON.stringify({ game_ids: ids }) });
            }}
          />
        </div>
      </div>
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
