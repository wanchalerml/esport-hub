"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";

type Key = "invite" | "sso" | "google" | "email" | "other" | "unknown";
export const SOURCE_ORDER: Key[] = ["invite", "sso", "google", "email", "other", "unknown"];
export interface Day {
  day: string;
  counts: Partial<Record<Key, number>>;
  total: number;
}

/** #admin-user-list-plus ①: แท่งซ้อนตามช่องทาง 30 วัน (SVG เอง ไม่มี lib) · ชี้/แตะแท่ง = ตัวเลขของวันนั้น */
export function SignupChart({ t, days }: { t: UI["adminUsers"]; days: Day[] }) {
  const [sel, setSel] = useState<number>(days.length - 1);
  const max = Math.max(1, ...days.map((d) => d.total));
  const W = 300;
  const H = 120;
  const bw = W / days.length;
  const d = days[sel];
  return (
    <section className="card admin-chart">
      <div className="admin-chart-head">
        <strong>{t.chartTitle}</strong>
        <span className="help" aria-live="polite">
          {d.day} · {t.chartTotal.replace("{n}", String(d.total))}
          {SOURCE_ORDER.filter((k) => d.counts[k]).map((k) => ` · ${t.sources[k]} ${d.counts[k]}`).join("")}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 14}`} className="admin-chart-svg" role="img" aria-label={t.chartTitle} onPointerLeave={() => setSel(days.length - 1)}>
        <line x1="0" x2={W} y1={H} y2={H} className="admin-chart-axis" />
        {days.map((day, i) => {
          let y = H;
          return (
            <g key={day.day} onPointerEnter={() => setSel(i)} onClick={() => setSel(i)} className={i === sel ? "on" : undefined} data-day={day.day} data-total={day.total}>
              <title>{`${day.day}: ${day.total}`}</title>
              <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
              {SOURCE_ORDER.map((k) => {
                const n = day.counts[k] ?? 0;
                if (!n) return null;
                const h = Math.max(1, (n / max) * (H - 4));
                y -= h;
                return <rect key={k} x={i * bw + 1} y={y} width={Math.max(1, bw - 2)} height={h} rx={1.5} className={`src-${k}`} />;
              })}
            </g>
          );
        })}
        <text x="0" y={H + 12} className="admin-chart-label">{days[0].day.slice(5)}</text>
        <text x={W} y={H + 12} textAnchor="end" className="admin-chart-label">{days[days.length - 1].day.slice(5)}</text>
      </svg>
    </section>
  );
}
