"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

type Pair = { id: string; lang: string | null; dur_ms: number; orig: string; fixed: string; review: string; updated_at: number };
type Data = { review: string; pairs: Pair[]; counts: Record<string, number> };
const TABS = ["pending", "approved", "rejected"] as const;

/** ตรวจคู่คำถอดเสียง (#stt-correct): ฟังเสียง · เทียบเครื่องถอด/เจ้าของแก้ · ใช้ได้/ไม่ใช้/ลบ · ส่งออกชุดทดสอบ */
export function AdminSttPairs({ u, initial }: { u: UI; initial: Data }) {
  const [d, setD] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const load = async (review: string) => setD(await api<Data>(`/chat/api/admin/stt-pairs?review=${review}`));
  const act = async (f: () => Promise<unknown>) => {
    setErr(null);
    try {
      await f();
      await load(d.review);
    } catch {
      setErr(u.error);
    }
  };
  const label = { pending: u.sttAdminPending, approved: u.sttAdminApproved, rejected: u.sttAdminRejected } as Record<string, string>;
  return (
    <div className="stack" data-testid="admin-stt-pairs">
      <p className="help" style={{ margin: 0 }}>{u.sttAdminHelp}</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <button key={t} type="button" className={`btn-sm${d.review === t ? " btn-primary" : ""}`} aria-pressed={d.review === t} onClick={() => void load(t)}>
            {label[t]} ({d.counts[t] ?? 0})
          </button>
        ))}
        <a className="btn-sm" href="/chat/api/admin/stt-pairs/export" download="stt-pairs.json">
          {u.sttAdminExport}
        </a>
      </div>
      {d.pairs.length === 0 && <p className="help">{u.sttAdminEmpty}</p>}
      {d.pairs.map((p) => (
        <section key={p.id} className="card stack stt-pair" data-testid="stt-pair">
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="badge">{p.lang ?? "?"}</span>
            <span className="help">{(p.dur_ms / 1000).toFixed(1)} s</span>
            <audio controls preload="none" src={`/chat/api/admin/stt-pairs/${p.id}/audio`} style={{ maxWidth: "100%", height: 36 }} />
          </div>
          <div className="stt-pair-cmp">
            <div>
              <span className="help">{u.sttAdminOrig}</span>
              <p lang={p.lang ?? undefined}>{p.orig}</p>
            </div>
            <div>
              <span className="help">{u.sttAdminFixed}</span>
              <p lang={p.lang ?? undefined} data-testid="stt-pair-fixed">{p.fixed}</p>
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {p.review !== "approved" && (
              <button type="button" className="btn-sm btn-primary" data-testid="stt-pair-approve" onClick={() => void act(() => api(`/chat/api/admin/stt-pairs/${p.id}/review`, { method: "POST", body: JSON.stringify({ verdict: "approved" }) }))}>
                {u.sttAdminApprove}
              </button>
            )}
            {p.review !== "rejected" && (
              <button type="button" className="btn-sm" onClick={() => void act(() => api(`/chat/api/admin/stt-pairs/${p.id}/review`, { method: "POST", body: JSON.stringify({ verdict: "rejected" }) }))}>
                {u.sttAdminReject}
              </button>
            )}
            <button type="button" className="btn-sm danger" onClick={() => void act(() => api(`/chat/api/admin/stt-pairs/${p.id}`, { method: "DELETE" }))}>
              {u.sttAdminDelete}
            </button>
          </div>
        </section>
      ))}
      {err && <p className="err">{err}</p>}
    </div>
  );
}
