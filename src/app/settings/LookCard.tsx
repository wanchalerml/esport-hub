"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { swWipe } from "@/lib/local-store";
import { asTheme, chooseLook, readLookCookie, THEME_COOKIE, THEMES, type Theme } from "@/lib/look";

/** การ์ด "หน้าตาแอป" (#theme-toggle) — ค่าเดียวกับหน้าฉันของแอป · เปลี่ยนทันที · ล้างหน้าที่ service worker เก็บไว้ */
export function LookCard({ u, theme: t0 }: { u: UI; theme: Theme }) {
  const [theme, setTheme] = useState(t0);
  useEffect(() => {
    // หน้านี้อาจมาจากที่เก็บไว้ หรือเพิ่งเปลี่ยนจากหน้าของแอป → ยึด cookie ปัจจุบัน
    const sync = () => setTheme(asTheme(readLookCookie(THEME_COOKIE)));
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
    chooseLook(THEME_COOKIE, v);
    void swWipe();
  };
  return (
    <section className="card look-card" data-testid="look-card" aria-labelledby="look-h">
      <h2 id="look-h">{u.look.title}</h2>
      <Row name="arena-theme" label={u.look.color} value={theme} options={THEMES.map((v) => [v, u.look[v]] as const)} onPick={pickTheme} />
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
