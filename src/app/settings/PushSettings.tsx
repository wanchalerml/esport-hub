"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { isIos } from "@/lib/install";

type Status = { enabled: boolean; publicKey: string | null; devices: number; hide_content: boolean };

const fromB64u = (s: string) => {
  const p = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(p + "===".slice((p.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/**
 * แจ้งเตือน push (#esport-discordlike PR-A) — ขอสิทธิ์เฉพาะตอนผู้ใช้กดปุ่มเท่านั้น
 * iPhone/iPad: ต้องติดตั้งแอปลงหน้าจอโฮมก่อน (Safari ให้ push เฉพาะแอปที่ติดตั้ง)
 */
export function PushSettings({ u }: { u: UI }) {
  const [st, setSt] = useState<Status | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [env, setEnv] = useState<"ok" | "unsupported" | "ios-install" | "denied">("ok");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void api<Status>("/api/push").then(setSt, () => setSt(null));
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isIos(navigator.userAgent, navigator.maxTouchPoints) && !standalone) return setEnv("ios-install");
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setEnv("unsupported");
    if (Notification.permission === "denied") setEnv("denied");
    void navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then(setSub, () => {});
  }, []);

  const enable = async () => {
    if (!st?.publicKey) return;
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setEnv(perm === "denied" ? "denied" : "ok");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(st.publicKey) as unknown as BufferSource });
      setSt(await api<Status>("/api/push/subscriptions", { method: "POST", body: JSON.stringify(s.toJSON()) }));
      setSub(s);
      setMsg(u.pushEnabledOn);
    } catch (x) {
      setMsg(`${u.error} (${x instanceof Error ? x.message : ""})`);
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    if (!sub) return;
    setBusy(true);
    try {
      await api("/api/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
      setSub(null);
      setMsg(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack" data-guide="push">
      <strong>{u.pushTitle}</strong>
      <p className="help" style={{ margin: 0 }}>{u.pushWhat}</p>
      {st && !st.enabled && <p className="help" style={{ margin: 0 }}>{u.pushNotConfigured}</p>}
      {env === "ios-install" && <p className="banner" style={{ margin: 0 }}>{u.pushIosInstall}</p>}
      {env === "unsupported" && <p className="help" style={{ margin: 0 }}>{u.pushUnsupported}</p>}
      {env === "denied" && <p className="help" style={{ margin: 0 }}>{u.pushDenied}</p>}
      {st?.enabled && env === "ok" && (
        sub ? (
          <>
            <p className="help" style={{ margin: 0 }}>✓ {u.pushEnabledOn}</p>
            <button type="button" className="btn" disabled={busy} onClick={disable}>{u.pushDisable}</button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={enable}>{u.pushEnable}</button>
        )
      )}
      {st && (
        <label className="check">
          <input
            type="checkbox"
            checked={st.hide_content}
            onChange={async (e) => setSt(await api<Status>("/api/push/prefs", { method: "PUT", body: JSON.stringify({ hide_content: e.target.checked }) }))}
          />{" "}
          {u.pushHideContent}
        </label>
      )}
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
