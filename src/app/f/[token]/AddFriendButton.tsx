"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";
import { chatGo } from "@/lib/chat-go";
import { detectInApp } from "@/lib/in-app";

/** กำลังพาไปล็อกอินจากลิงก์เชิญ (#arena-invite-autofriend) — คุกกี้ของเราเอง (host-only · ตั้งจากหน้านี้เท่านั้น) อยู่ 1 วัน ข้าม login/Google/SSO/onboarding */
export const INVITE_COOKIE = "__Host-eh_invite";
const setInvite = (token: string | null) => {
  document.cookie = `${INVITE_COOKIE}=${token ?? ""}; Path=/; Max-Age=${token ? 86400 : 0}; SameSite=Lax; Secure`;
};

/**
 * #invite-to-chat (Kelvin 9 ธ.ค. "เพิ่มเพื่อนแล้วไปหน้าแชทเลย"): เปิดลิงก์/สแกน QR = ทำให้เองทันที ไม่มีหน้ายืนยัน
 * ยังไม่ล็อกอิน → login (next กลับมาที่ลิงก์) · ล็อกอินแล้ว → เป็นเพื่อน (POST + CSRF จากหน้านี้) → ห้อง DM · เป็นเพื่อนอยู่แล้ว → ห้อง DM เดิม
 * ปุ่มยังอยู่เป็นทางสำรอง (เกิดข้อผิดพลาด)
 */
export function AddFriendButton({ u, token, relation }: { u: UI; token: string; relation: string }) {
  const [state, setState] = useState(relation);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const go = async () => {
    setErr(null);
    if (state === "login") {
      setInvite(token);
      window.location.replace(withBase(`/login?next=${encodeURIComponent(`/f/${token}`)}`));
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify({ token }) });
      setInvite(null);
      if (r.threadId) return chatGo(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`, true);
      setState("pending_out");
    } catch (e) {
      setInvite(null);
      setErr(u.friendErrors[e instanceof Error ? e.message : ""] ?? u.error);
    }
    setBusy(false);
  };
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    // #invite-to-superapp: เบราว์เซอร์ในแอป (LINE/FB/Messenger/TikTok…) + ยังไม่ล็อกอิน → ไม่พาไปล็อกอินเอง (Google ล็อกอินในนั้นไม่ได้)
    // ให้การ์ด "เปิดใน Chrome/Safari" (InviteOpenOutside) ทำงานก่อน · ปุ่มยังกดได้ (ลิงก์อีเมลล็อกอินได้)
    if (relation === "login" && detectInApp(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches) return void setBusy(false);
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  if (state === "pending_out") return <p role="status" className="help">{u.requestSent}</p>;
  return (
    <>
      {busy && !err && <p role="status" className="help" data-testid="invite-opening">{u.inviteOpening}</p>}
      {!busy && (
        <button className="btn btn-primary" onClick={go} data-testid="invite-accept">
          {state === "friends" ? u.openChat : <><Icon name="user-plus" size={20} /> {u.acceptInvite}</>}
        </button>
      )}
      {err && <p className="err">{err}</p>}
    </>
  );
}

/** ลิงก์ของตัวเอง: แชร์ (แชร์ของเครื่อง หรือคัดลอก) */
export function ShareOwnLink({ u, url }: { u: UI; url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-primary"
      data-testid="invite-share"
      onClick={async () => {
        const nav = navigator as Navigator & { share?: (d: { url: string; title?: string }) => Promise<void> };
        if (nav.share) return void (await nav.share({ url, title: "AaiixZ Chat" }).catch(() => {}));
        await navigator.clipboard?.writeText(url).catch(() => {});
        setCopied(true);
      }}
    >
      <Icon name="share" size={20} /> {copied ? u.copied : u.shareLink}
    </button>
  );
}
