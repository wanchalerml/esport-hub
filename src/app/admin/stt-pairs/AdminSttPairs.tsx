"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { ts } from "@/lib/text-size";

type Pair = { id: string; lang: string | null; dur_ms: number; orig: string; fixed: string; review: string; source?: string; script_id?: string | null; updated_at: number };
type Data = { review: string; pairs: Pair[]; counts: Record<string, number> };
const TABS = ["pending", "spot", "approved", "rejected"] as const;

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
  const label = { pending: u.sttAdminPending, spot: u.sttAdminSpot, approved: u.sttAdminApproved, rejected: u.sttAdminRejected } as Record<string, string>;
  return (
    <div className="stack" data-testid="admin-stt-pairs">
      <p className="help" style={{ margin: 0 }}>{u.sttAdminHelp}</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <button key={t} type="button" className={`btn-sm${d.review === t ? " btn-primary" : ""}`} aria-pressed={d.review === t} data-testid={`stt-tab-${t}`} onClick={() => void load(t)}>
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
            {p.source === "lab" && <span className="badge" data-testid="stt-pair-lab">{u.sttAdminLab} · {p.script_id}</span>}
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
            {(p.review !== "approved" || d.review === "spot") && (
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
      <LabInvites u={u} />
    </div>
  );
}

type Invite = { id: string; label: string; created_at: number; expires_at: number; revoked_at: number | null; uses: number; lang: string };
/** #lao-record-verify: ลิงก์เชิญหน้าอัดลาว (token แสดงครั้งเดียวตอนสร้าง) */
function LabInvites({ u }: { u: UI }) {
  const [list, setList] = useState<Invite[] | null>(null);
  const [label, setLabel] = useState("");
  const [days, setDays] = useState(14);
  const [lang, setLang] = useState<"lo" | "th">("lo");
  const [link, setLink] = useState<string | null>(null);
  const load = async () => setList((await api<{ invites: Invite[] }>("/chat/api/admin/voice-lab/invites")).invites);
  useEffect(() => {
    void load().catch(() => setList([]));
  }, []);
  return (
    <section className="card stack" data-testid="lab-invites">
      <h2 style={{ margin: 0, fontSize: ts(16) }}>{u.labInvites}</h2>
      <form
        className="row"
        style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await api<{ path: string }>("/chat/api/admin/voice-lab/invites", { method: "POST", body: JSON.stringify({ label, days, lang }) });
          setLink(`${location.origin}/chat${r.path}`);
          setLabel("");
          await load();
        }}
      >
        <label className="stack" style={{ gap: 4 }}>
          <span className="help">{u.labInviteLabel}</span>
          <input value={label} maxLength={60} required onChange={(e) => setLabel(e.target.value)} data-testid="lab-invite-label" />
        </label>
        <label className="stack" style={{ gap: 4, width: 80 }}>
          <span className="help">lang</span>
          <select value={lang} onChange={(e) => setLang(e.target.value as "lo" | "th")} data-testid="lab-invite-lang">
            <option value="lo">lo</option>
            <option value="th">th</option>
          </select>
        </label>
        <label className="stack" style={{ gap: 4, width: 110 }}>
          <span className="help">{u.labInviteDays}</span>
          <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </label>
        <button className="btn-sm btn-primary" data-testid="lab-invite-create">{u.labInviteCreate}</button>
      </form>
      {link && (
        <p className="support-notice" style={{ margin: 0 }}>
          {u.labInviteOnce}
          <br />
          <code data-testid="lab-invite-link" style={{ overflowWrap: "anywhere" }}>{link}</code>
        </p>
      )}
      {list?.map((i) => (
        <div key={i.id} className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }} data-testid="lab-invite">
          <strong>{i.label}</strong>
          <span className="help">{u.labInviteUses.replace("{n}", String(i.uses))}</span>
          <span className="help">{i.revoked_at ? u.labInviteRevoked : u.labInviteExpires.replace("{date}", new Date(i.expires_at).toISOString().slice(0, 10))}</span>
          {!i.revoked_at && (
            <button type="button" className="btn-sm danger" onClick={async () => (await api(`/chat/api/admin/voice-lab/invites/${i.id}`, { method: "DELETE" }), await load())}>
              {u.labInviteRevoke}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
