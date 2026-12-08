"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { Icon, iconButtonProps } from "@/components/Icon";
import { currentSubscription, disablePush, enablePush, loadPushStatus, pushEnv, type PushEnv } from "@/lib/push-client";
import { onShellOrigin } from "@/lib/arena-nav-hide";

const KEY = "push-prompt-dismissed";
const AGAIN_MS = 14 * 24 * 3600_000;
const MOVE_KEY = "push-move-dismissed";
const MOVE_AGAIN_MS = 30 * 24 * 3600_000;

const dismissedWithin = (key: string, ms: number) => {
  try {
    const at = Number(localStorage.getItem(key) ?? 0);
    return !!at && Date.now() - at < ms;
  } catch {
    return false;
  }
};

/**
 * แถบชวนเปิดแจ้งเตือนบน /home (#arena-call-push) — ขอสิทธิ์เมื่อผู้ใช้กดปุ่มเท่านั้น
 * iPhone ที่ยังไม่ติดตั้ง = แสดงขั้นตอนเพิ่มลงหน้าจอโฮมแทนปุ่ม · ปิดแล้วไม่ถามซ้ำ 14 วัน
 * #notify-contract-v2 ข้อ 7: arena.aaiixz.com ที่เปิดแจ้งเตือนอยู่ + บัญชีมีเครื่องที่สมัครผ่านแอป app.aaiixz.com → ชวน "ย้ายไปที่แอป"
 * (ยกเลิก subscription ของ arena ในเครื่องนี้เมื่อผู้ใช้กดเท่านั้น · ไม่ลบเอง · ไม่ใช่ตอนนี้ = ไม่ถาม 30 วัน)
 */
export function PushPrompt({ u }: { u: UI }) {
  const [show, setShow] = useState<null | { env: PushEnv; key: string; move?: PushSubscription }>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    const env = pushEnv();
    if (env === "unsupported" || env === "denied") return;
    void (async () => {
      const st = await loadPushStatus().catch(() => null);
      if (!st?.enabled || !st.publicKey) return;
      const sub = env === "ok" && Notification.permission === "granted" ? await currentSubscription() : null;
      if (sub) {
        if (!onShellOrigin() && st.app_devices > 0 && !dismissedWithin(MOVE_KEY, MOVE_AGAIN_MS) && !off) setShow({ env, key: st.publicKey, move: sub });
        return;
      }
      if (dismissedWithin(KEY, AGAIN_MS)) return;
      if (!off) setShow({ env, key: st.publicKey });
    })();
    return () => {
      off = true;
    };
  }, []);

  if (!show) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(show.move ? MOVE_KEY : KEY, String(Date.now()));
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
  if (show.move) {
    const sub = show.move;
    const move = async () => {
      setBusy(true);
      try {
        await disablePush(sub);
        setShow(null);
      } catch {
        // ไม่สำเร็จ = คงแถบไว้ให้กดใหม่
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="install-banner" role="region" aria-label={u.pushTitle} data-testid="push-move">
        <Icon name="bell" size={28} />
        <span className="grow">{u.pushMove}</span>
        <button className="btn-sm primary" disabled={busy} onClick={move} data-testid="push-move-btn">{u.pushMoveBtn}</button>
        <button {...iconButtonProps(u.pushCtaLater, "glass", "sm")} onClick={dismiss}>
          <Icon name="x" size={18} />
        </button>
      </div>
    );
  }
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
