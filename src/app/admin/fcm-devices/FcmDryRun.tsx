"use client";
import { useState } from "react";
import { api } from "@/lib/api";

type Dry = { status: string; project?: string; http?: number; devices: { app: string | null; ver: string | null; ok: boolean; http?: number; code?: string }[] };
type L = { dryBtn: string; dryRunning: string; dryProject: string; dryOk: string; dryNoDevice: string; dryNoSecret: string; dryAuthFailed: string; dryFailed: string };

/** #fcm-dry-run-validation: ปุ่ม "ตรวจ FCM" (validate_only · ไม่ส่งถึงเครื่อง) · แสดงรหัส + project_id ของคีย์ */
export function FcmDryRun({ t }: { t: L }) {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Dry | null>(null);
  const [err, setErr] = useState(false);
  async function run() {
    setBusy(true);
    setErr(false);
    try {
      setR(await api<Dry>("/chat/api/admin/fcm-dry-run", { method: "POST", body: "{}" }));
    } catch {
      setErr(true);
    }
    setBusy(false);
  }
  const head = !r ? "" : r.status === "ok" ? t.dryOk : r.status === "no_secret" ? t.dryNoSecret : r.status === "no_devices" ? t.dryNoDevice : r.status === "auth_failed" ? t.dryAuthFailed : t.dryFailed;
  return (
    <div className="stack" data-testid="admin-fcm-dryrun">
      <button type="button" className="btn" onClick={run} disabled={busy} data-testid="admin-fcm-dryrun-btn">{busy ? t.dryRunning : t.dryBtn}</button>
      {err && <p className="help" role="alert">{t.dryFailed}</p>}
      {r && (
        <div role="status" data-testid="admin-fcm-dryrun-result">
          <p style={{ margin: 0 }}><b>{head}</b>{r.http ? ` · HTTP ${r.http}` : ""}</p>
          {r.project && <p className="help" style={{ margin: 0 }}>{t.dryProject}: <code>{r.project}</code></p>}
          {r.devices.map((d, i) => (
            <p key={i} className="help" style={{ margin: 0 }}>
              {(d.app ?? "—") + " " + (d.ver ?? "")} · {d.ok ? "✅ OK" : `❌ ${d.code ?? "error"}${d.http ? ` (${d.http})` : ""}`}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
