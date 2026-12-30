"use client";
import { chatReload } from "@/lib/chat-go";
import { useState } from "react";
import { wipeLocal } from "@/lib/local-store";
import { nameOf } from "@/components/Avatar";
import type { Dict } from "@/i18n/dict";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

interface Props {
  u: UI;
  t: Dict;
  me: { username: string | null; display_name: string | null; country_zone: string | null; allow_stranger_dm: boolean; age_group: string };
  zones: { code: string; name: string }[];
  blocks: { blocked_id: string; username: string | null; display_name: string | null }[];
  reports: { id: string; target_type: string; reason: string; status: string; created_at: number }[];
  /** ส่วนที่แสดงในหน้าตั้งค่าย่อย (#esport-profile) */
  show: ("zone" | "dm" | "blocks" | "reports" | "logout")[];
}

export function SettingsClient({ u, t, me, zones, blocks, reports, show }: Props) {
  const has = (k: Props["show"][number]) => show.includes(k);
  const [msg, setMsg] = useState<string | null>(null);
  // #arena-age-jit-ก: ยังไม่มีวันเกิด (unknown) ติ๊กได้ → เซิร์ฟเวอร์ถามวันเกิดก่อน (แผ่นในหน้า) · วัยรุ่นที่รู้อายุแล้ว = ล็อก
  const teen = me.age_group === "teen";
  return (
    <>
      {(has("zone") || has("dm")) && <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const r = await api<{ account_status: string }>("/chat/api/me", {
              method: "PATCH",
              body: JSON.stringify(has("zone") ? { country_zone: f.get("zone") } : { allow_stranger_dm: f.get("dm") === "on" }),
            });
            // ย้ายเข้าโซนไทยตอนอายุ < 20 → ต้องให้ผู้ปกครองยินยอม
            if (r.account_status !== "active") window.location.href = withBase("/consent");
            else if (me.age_group === "unknown") chatReload(); // เพิ่งกรอกวันเกิด → แสดงสถานะตามอายุจริง
            else setMsg(u.save + " ✓");
          } catch (x) {
            setMsg(`${u.error} (${x instanceof Error ? x.message : ""})`);
          }
        }}
      >
        {has("zone") && <label>
          {t.countryZone}
          <select name="zone" defaultValue={me.country_zone ?? "th"}>
            {zones.map((z) => <option key={z.code} value={z.code}>{z.name}</option>)}
          </select>
        </label>}
        {has("dm") && <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="checkbox" name="dm" defaultChecked={me.allow_stranger_dm} disabled={teen} style={{ width: "auto", minHeight: 0, margin: 0 }} />
          {u.allowStrangerDm}
        </label>}
        {has("dm") && teen && <p className="help" style={{ margin: 0 }}>{u.teenLocked}</p>}
        <button className="btn btn-primary">{u.save}</button>
        {msg && <p role="status" className="help">{msg}</p>}
      </form>}

      {has("blocks") && <>
      <h2 className="section-title">{u.blocked}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {blocks.length === 0 && <p className="help">—</p>}
        {blocks.map((b) => (
          <div key={b.blocked_id} className="row">
            <span className="grow">{nameOf(b)}</span>
            <button
              className="btn-sm"
              onClick={async () => {
                await api(`/chat/api/blocks/${b.blocked_id}`, { method: "DELETE" });
                chatReload();
              }}
            >
              {u.unblock}
            </button>
          </div>
        ))}
      </section>

      </>}
      {has("reports") && <>
      <h2 className="section-title">{u.myReports}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {reports.length === 0 && <p className="help">—</p>}
        {reports.map((r) => (
          <div key={r.id} className="row">
            <span className="grow">
              {r.target_type} · {u.reasons[r.reason] ?? r.reason}
              <br />
              <span className="help">{new Date(r.created_at).toLocaleString()}</span>
            </span>
            <span className="badge">{r.status}</span>
          </div>
        ))}
      </section>

      </>}
      {has("logout") && <button
        className="btn"
        style={{ marginTop: 16 }}
        onClick={async () => {
          await api("/chat/api/auth/logout", { method: "POST" });
          await wipeLocal(); // ล้างแชท/หน้าในเครื่อง (#esport-instant)
          window.location.href = withBase("/");
        }}
      >
        {t.logout}
      </button>}
    </>
  );
}
