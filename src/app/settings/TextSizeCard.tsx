"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { asTextSize, TEXT_SIZE_EVENT, TEXT_SIZE_KEY, TEXT_SIZES, type TextSize } from "@/lib/text-size";

/** การ์ด "ขนาดตัวหนังสือ" (#text-size-web) — เมนูเดียวกับหน้าฉันของแอป จำในเครื่องนี้เท่านั้น
 *  แอป Android ปรับให้เอง = ซ่อน · เครื่องปิดที่เก็บข้อมูล = ซ่อน (เลือกแล้วหน้าถัดไปลืม ไม่ช่วยใคร) */
export function TextSizeCard({ u }: { u: UI }) {
  const [size, setSize] = useState<TextSize>("100");
  const [usable, setUsable] = useState(true);
  useEffect(() => {
    const sync = () => {
      try {
        setSize(asTextSize(localStorage.getItem(TEXT_SIZE_KEY)));
      } catch {
        setUsable(false);
      }
    };
    try {
      localStorage.setItem(`${TEXT_SIZE_KEY}-t`, "1");
      localStorage.removeItem(`${TEXT_SIZE_KEY}-t`);
    } catch {
      setUsable(false);
    }
    if ("ArenaAndroid" in window) setUsable(false);
    sync();
    addEventListener("pageshow", sync);
    addEventListener("storage", sync);
    return () => {
      removeEventListener("pageshow", sync);
      removeEventListener("storage", sync);
    };
  }, []);
  const pick = (v: TextSize) => {
    try {
      if (v === "100") localStorage.removeItem(TEXT_SIZE_KEY);
      else localStorage.setItem(TEXT_SIZE_KEY, v);
    } catch {
      return;
    }
    setSize(v);
    dispatchEvent(new Event(TEXT_SIZE_EVENT));
  };
  if (!usable) return null;
  return (
    <section className="card ts-card" data-testid="text-size-card" aria-labelledby="ts-h">
      <h2 id="ts-h">{u.textSize.title}</h2>
      <p className="ts-sample">{u.textSize.sample}</p>
      <div className="ts-list" role="radiogroup" aria-labelledby="ts-h">
        {TEXT_SIZES.map((v) => (
          <label key={v} className="ts-opt">
            <input type="radio" name="text-size" value={v} checked={size === v} onChange={() => pick(v)} />
            <span className="ts-name" style={{ fontSize: `${Math.max(14, 0.16 * Number(v))}px` }}>{u.textSize[v]}</span>
            <span className="ts-aa" aria-hidden style={{ fontSize: `${0.16 * Number(v)}px` }}>Aa</span>
            <span className="ts-pct">{v}%</span>
          </label>
        ))}
      </div>
      <p className="ts-hint">{u.textSize.hint}</p>
    </section>
  );
}
