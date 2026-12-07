"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { currentSubscription, disablePush, enablePush, loadPushStatus, pushEnv, setPushPrefs, type PushEnv, type PushStatus } from "@/lib/push-client";
import { ringPrefs, setMsgSound } from "@/lib/ring";

/**
 * แจ้งเตือน push (#esport-discordlike PR-A · #arena-call-push) — ขอสิทธิ์เฉพาะตอนผู้ใช้กดปุ่มเท่านั้น
 * iPhone/iPad: ต้องติดตั้งแอปลงหน้าจอโฮมก่อน (Safari ให้ push เฉพาะแอปที่ติดตั้ง)
 * เปิด/ปิดแยก: สายเข้า · ข้อความ · รายห้อง (ปิดเสียงในห้อง) · เสียงในแอป
 */
export function PushSettings({ u }: { u: UI }) {
  const [st, setSt] = useState<PushStatus | null>(null);
  const [sub, setSub] = useState<PushSubscription | null>(null);
  const [env, setEnv] = useState<PushEnv>("ok");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [blip, setBlip] = useState(true);

  useEffect(() => {
    void loadPushStatus().then(setSt, () => setSt(null));
    setBlip(ringPrefs().msg);
    const e = pushEnv();
    setEnv(e);
    if (e === "ok" || e === "denied") void currentSubscription().then(setSub);
  }, []);

  const enable = async () => {
    if (!st?.publicKey) return;
    setBusy(true);
    try {
      const r = await enablePush(st.publicKey);
      if (r === "denied") setEnv("denied");
      else if (r !== "dismissed") {
        setSt(r.st);
        setSub(r.sub);
        setMsg(u.pushEnabledOn);
      }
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
      await disablePush(sub);
      setSub(null);
      setMsg(null);
    } finally {
      setBusy(false);
    }
  };
  const pref = (k: "hide_content" | "calls" | "msgs") => async (e: React.ChangeEvent<HTMLInputElement>) => setSt(await setPushPrefs({ [k]: e.target.checked }));

  return (
    <section className="card stack" data-guide="push" data-testid="push-settings">
      <strong>{u.pushTitle}</strong>
      <p className="help" style={{ margin: 0 }}>{u.pushWhat}</p>
      {st && !st.enabled && <p className="help" style={{ margin: 0 }}>{u.pushNotConfigured}</p>}
      {env === "ios-install" && (
        <>
          <p className="banner" style={{ margin: 0 }}>{u.pushIosInstall}</p>
          <p className="help" style={{ margin: 0 }}>{u.pushIosSteps}</p>
        </>
      )}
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
        <>
          <label className="check">
            <input type="checkbox" data-testid="push-calls" checked={st.calls} onChange={pref("calls")} /> {u.pushCalls}
          </label>
          <label className="check">
            <input type="checkbox" data-testid="push-msgs" checked={st.msgs} onChange={pref("msgs")} /> {u.pushMsgs}
          </label>
          <label className="check">
            <input type="checkbox" checked={st.hide_content} onChange={pref("hide_content")} /> {u.pushHideContent}
          </label>
        </>
      )}
      <label className="check">
        <input
          type="checkbox"
          data-testid="push-blip"
          checked={blip}
          onChange={(e) => {
            setMsgSound(e.target.checked);
            setBlip(e.target.checked);
          }}
        />{" "}
        {u.pushMsgSound}
      </label>
      <p className="help" style={{ margin: 0 }}>{u.pushPerChat}</p>
      {msg && <p className="help" role="status">{msg}</p>}
    </section>
  );
}
