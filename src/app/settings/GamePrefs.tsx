"use client";
import { useRef, useState } from "react";
import { GamePicker } from "@/components/GamePicker";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

/** กำลังเล่น + เกมโปรด (ข้อมูลสมาชิกสำหรับอันดับเกม) — ตัวเลือกเกมชุดเดียวทั้งแอป (#esport-games-picker) */
export function GamePrefs({ u, zone, names, playing, favorites }: { u: UI; zone: string; names: Record<string, string>; playing: string | null; favorites: string[] }) {
  const [fav, setFav] = useState<string[]>(favorites);
  const [play, setPlay] = useState<string[]>(playing ? [playing] : []);
  const [msg, setMsg] = useState<string | null>(null);
  // #games-picker-race: เลือกเร็ว ๆ หลายเกม = PUT หลายตัวพร้อมกัน → ถึง server สลับลำดับได้ (ค่าเก่าทับค่าใหม่ · โหลดใหม่เกมหาย)
  // → บันทึกเรียงคิวทีละครั้ง และส่งค่าล่าสุดเสมอ (ค่าสุดท้ายที่ server = ค่าสุดท้ายที่ผู้ใช้เลือก)
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<{ fav: string[]; play: string | null }>({ fav: favorites, play: playing });
  const save = (send: () => Promise<unknown>) => {
    const next = queue.current.then(send, send);
    queue.current = next.catch(() => {});
    return next;
  };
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
              latest.current.play = ids[0] ?? null;
              await save(() => api("/chat/api/me/playing", { method: "PUT", body: JSON.stringify({ game_id: latest.current.play }) }));
              setMsg(`${u.playingNow} ✓`);
            }}
          />
        </div>
      </div>
      <div>
        <strong style={{ fontSize: 14 }}>{u.favoriteGames}</strong>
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
              latest.current.fav = ids;
              await save(() => api("/chat/api/me/favorites", { method: "PUT", body: JSON.stringify({ game_ids: latest.current.fav }) }));
            }}
          />
        </div>
      </div>
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
