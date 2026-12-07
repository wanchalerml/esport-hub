"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { Icon, iconButtonProps } from "@/components/Icon";
import { currentSubscription, enablePush, loadPushStatus, pushEnv, type PushEnv } from "@/lib/push-client";

const KEY = "push-prompt-dismissed";
const AGAIN_MS = 14 * 24 * 3600_000;

/**
 * แถบชวนเปิดแจ้งเตือนบน /home (#arena-call-push) — ขอสิทธิ์เมื่อผู้ใช้กดปุ่มเท่านั้น
 * iPhone ที่ยังไม่ติดตั้ง = แสดงขั้นตอนเพิ่มลงหน้าจอโฮมแทนปุ่ม · ปิดแล้วไม่ถามซ้ำ 14 วัน
 */
export function PushPrompt({ u }: { u: UI }) {
  const [show, setShow] = useState<null | { env: PushEnv; key: string }>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    try {
      const at = Number(localStorage.getItem(KEY) ?? 0);
      if (at && Date.now() - at < AGAIN_MS) return;
    } catch {
      // ไม่มี storage = ถามได้
    }
    const env = pushEnv();
    if (env === "unsupported" || env === "denied") return;
    void (async () => {
      const st = await loadPushStatus().catch(() => null);
      if (!st?.enabled || !st.publicKey) return;
      if (env === "ok") {
        if (Notification.permission === "granted" && (await currentSubscription())) return;
      }
      if (!off) setShow({ env, key: st.publicKey });
    })();
    return () => {
      off = true;
    };
  }, []);

  if (!show) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      // ปิดแค่รอบนี้
    }
    setShow(null);
  };
  const enable = async () => {
    setBusy(true);
    try {
      const r = await enablePush(show.key);
      if (r === "dismissed") return;
      if (r === "denied") dismiss();
      else setShow(null);
    } catch {
      dismiss();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="install-banner" role="region" aria-label={u.pushTitle} data-testid="push-prompt">
      <Icon name="bell" size={28} />
      <span className="grow">{show.env === "ios-install" ? u.pushIosSteps : u.pushCta}</span>
      {show.env === "ok" && (
        <button className="btn-sm primary" disabled={busy} onClick={enable}>{u.pushCtaBtn}</button>
      )}
      <button {...iconButtonProps(u.pushCtaLater, "glass", "sm")} onClick={dismiss}>
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}
