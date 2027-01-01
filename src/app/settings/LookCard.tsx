"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { swWipe } from "@/lib/local-store";
import { asLook, asTheme, LOOK_COOKIE, LOOKS, THEME_COOKIE, THEMES, type Look, type Theme } from "@/lib/look";

/** ผู้ใช้เลือก → จำ 1 ปี + เปลี่ยนทันที (LOOK_SCRIPT ใน look.ts หรือ nav.js ของแอป — สัญญาเดียวกัน) */
function chooseLook(kind: "theme" | "look", value: Theme | Look) {
  (window as unknown as { arenaLook?: { set(k: string, v: string): boolean } }).arenaLook?.set(kind, value);
}

function readLookCookie(name: string): string | undefined {
  return document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];
}

/** การ์ด "หน้าตาแอป" (#theme-toggle สี · #glass-ui พื้นผิว) — ค่าเดียวกับหน้าฉันของแอป · เปลี่ยนทันที · ล้างหน้าที่ service worker เก็บไว้ */
export function LookCard({ u, theme: t0, look: l0 }: { u: UI; theme: Theme; look: Look }) {
  const [theme, setTheme] = useState(t0);
  const [look, setLook] = useState(l0);
  useEffect(() => {
    // หน้านี้อาจมาจากที่เก็บไว้ หรือเพิ่งเปลี่ยนจากหน้าของแอป → ยึด cookie ปัจจุบัน
    const sync = () => {
      setTheme(asTheme(readLookCookie(THEME_COOKIE)));
      setLook(asLook(readLookCookie(LOOK_COOKIE)));
    };
    sync();
    addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const pickTheme = (v: Theme) => {
    setTheme(v);
    chooseLook("theme", v);
    void swWipe();
  };
  const pickLook = (v: Look) => {
    setLook(v);
    chooseLook("look", v);
    void swWipe();
  };
  return (
    <section className="card look-card" data-testid="look-card" aria-labelledby="look-h">
      <h2 id="look-h">{u.look.title}</h2>
      <Row name="arena-theme" label={u.look.color} value={theme} options={THEMES.map((v) => [v, u.look[v]] as const)} onPick={pickTheme} />
      <Row name="arena-look" label={u.look.surface} value={look} options={LOOKS.map((v) => [v, u.look[v]] as const)} onPick={pickLook} />
      <p className="look-hint">{u.look.hint}</p>
    </section>
  );
}

function Row<T extends string>({ name, label, value, options, onPick }: { name: string; label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <fieldset className="look-row">
      <legend>{label}</legend>
      <div className="look-opts">
        {options.map(([v, text]) => (
          <label key={v} className="look-opt">
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onPick(v)} />
            <span className={`look-sw look-${v}`} aria-hidden />
            <span className="look-t">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
