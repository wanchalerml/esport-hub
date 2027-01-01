import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { LOCALE_NAMES } from "@/i18n/dict";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { sttRate } from "@/server/services/stt-stats";
import { SttAlerts } from "./SttAlerts";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

const SLOT: Record<string, number> = { th: 1, en: 2, "zh-Hans": 3, ko: 4, lo: 5, vi: 6, auto: 7 };
const W = 640;
const H = 240;
const PAD = { l: 84, r: 24, t: 14, b: 40 };

/** #stt-correct-rate: % ข้อความเสียงที่ถูกแก้ ต่อภาษา ต่อสัปดาห์ (8 สัปดาห์) + CER โดยประมาณ · ตัวเลขอย่างเดียว */
export default async function SttRatePage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/stt-rate");
  if (!me.is_app_admin) notFound();
  const d = await sttRate(ctx);
  const name = (l: string) => (l === "auto" ? u.sttRateAuto : (LOCALE_NAMES as Record<string, string>)[l] ?? l);
  const cell = (w: string, l: string) => d.cells.find((c) => c.week === w && c.lang === l);
  const max = Math.max(10, ...d.cells.map((c) => c.rate ?? 0));
  const top = Math.ceil(max / 10) * 10;
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / (d.weeks.length - 1);
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const ticks = [0, top / 2, top];
  const base = [...Object.entries(d.baseline.cer).map(([l, v]) => `${name(l)} CER ${v}%`), ...Object.entries(d.baseline.wer).map(([l, v]) => `${name(l)} WER ${v}%`)].join(" · ");
  const fmt = (v: number | null) => (v == null ? "–" : `${v}%`);
  return (
    <AppShell solid title={u.sttRateTitle} back="/admin" tab="settings" isAdmin wide>
      <div className="stack stt-rate" data-testid="stt-rate">
        <p className="help" style={{ margin: 0 }}>{u.sttRateHelp}</p>
        <SttAlerts u={u} alerts={d.alerts} names={Object.fromEntries([...d.langs, ...d.alerts.map((a) => a.lang)].map((l) => [l, name(l)]))} />
        <p className="help" style={{ margin: 0 }} data-testid="stt-rate-baseline">{u.sttRateBaseline.replace("{date}", d.baseline.date).replace("{list}", base)}</p>
        {d.langs.length === 0 ? (
          <p className="help" data-testid="stt-rate-empty">{u.sttRateEmpty}</p>
        ) : (
          <section className="card stack">
            <h2 style={{ margin: 0, fontSize: ts(16) }}>{u.sttRateRate}</h2>
            <ul className="stt-rate-legend" aria-hidden>
              {d.langs.map((l) => (
                <li key={l}>
                  <i style={{ background: `var(--series-${SLOT[l]})` }} />
                  {name(l)}
                </li>
              ))}
            </ul>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={u.sttRateChart} className="stt-rate-chart" data-testid="stt-rate-chart">
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
                  <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end">{t}%</text>
                </g>
              ))}
              {d.weeks.map((w, i) => (
                <text key={w} x={x(i)} y={H - 6} textAnchor="middle" className={i % 2 ? "odd" : undefined}>{w.slice(5)}</text>
              ))}
              {d.langs.map((l) => {
                const pts = d.weeks.map((w, i) => ({ i, w, c: cell(w, l) })).filter((p) => p.c?.rate != null);
                return (
                  <g key={l} style={{ color: `var(--series-${SLOT[l]})` }}>
                    {pts.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" points={pts.map((p) => `${x(p.i)},${y(p.c!.rate!)}`).join(" ")} />}
                    {pts.map((p) => (
                      <g key={p.w} className="pt">
                        <circle cx={x(p.i)} cy={y(p.c!.rate!)} r={12} fill="transparent" />
                        <circle cx={x(p.i)} cy={y(p.c!.rate!)} r={4} fill="currentColor" stroke="var(--card)" strokeWidth={2} />
                        <title>{`${name(l)} · ${p.w} · ${u.sttRateRate} ${p.c!.rate}% (${p.c!.corrected}/${p.c!.transcribed}) · ${u.sttRateCer} ${fmt(p.c!.cer_est)}`}</title>
                      </g>
                    ))}
                  </g>
                );
              })}
            </svg>
          </section>
        )}
        <section className="card stack" style={{ overflowX: "auto" }}>
          <h2 style={{ margin: 0, fontSize: ts(16) }}>{u.sttRateTable}</h2>
          <table className="stt-rate-table" data-testid="stt-rate-table">
            <thead>
              <tr>
                <th>{u.sttRateWeek}</th>
                <th>{u.sttRateLang}</th>
                <th>{u.sttRateVoice}</th>
                <th>{u.sttRateTranscribed}</th>
                <th>{u.sttRateCorrected}</th>
                <th>{u.sttRateRate}</th>
                <th>{u.sttRateCer}</th>
                <th>{u.sttRateCerFixed}</th>
              </tr>
            </thead>
            <tbody>
              {[...d.cells].reverse().map((c) => (
                <tr key={`${c.week}-${c.lang}`} data-lang={c.lang}>
                  <td>{c.week}</td>
                  <td>{name(c.lang)}</td>
                  <td>{c.voice}</td>
                  <td>{c.transcribed}</td>
                  <td>{c.corrected}</td>
                  <td>
                    {fmt(c.rate)}
                    {c.transcribed < d.min_sample && <span className="help" title={u.sttRateLow.replace("{n}", String(d.min_sample))}> *</span>}
                  </td>
                  <td>{fmt(c.cer_est)}</td>
                  <td>{fmt(c.cer_fixed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="help" style={{ margin: 0 }}>* {u.sttRateLow.replace("{n}", String(d.min_sample))}</p>
          <p className="help" style={{ margin: 0 }}>{u.sttRateCerNote}</p>
        </section>
      </div>
    </AppShell>
  );
}
