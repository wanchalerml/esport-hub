"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { withBase } from "@/lib/base-path";

/** กด "ตอบรับ" ไว้ก่อนล็อกอิน (#arena-invite-autofriend) — คุกกี้ของเราเอง (host-only · ตั้งจากหน้านี้เท่านั้น) อยู่ 1 วัน ข้าม login/Google/SSO/onboarding */
export const INVITE_COOKIE = "__Host-eh_invite";
const setInvite = (token: string | null) => {
  document.cookie = `${INVITE_COOKIE}=${token ?? ""}; Path=/; Max-Age=${token ? 86400 : 0}; SameSite=Lax; Secure`;
};

export function AddFriendButton({ u, token, relation, auto = false }: { u: UI; token: string; relation: string; auto?: boolean }) {
  const [state, setState] = useState(relation);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setErr(null);
    if (state === "login") {
      // ยังไม่ล็อกอิน: จำว่ากดตอบรับแล้ว → หน้าเข้าสู่ระบบ (Google / อีเมล / SSO) แล้วกลับมาที่ลิงก์นี้
      setInvite(token);
      window.location.href = withBase(`/login?next=${encodeURIComponent(`/f/${token}`)}`);
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ status: string; threadId?: string }>("/chat/api/friends/requests", { method: "POST", body: JSON.stringify({ token }) });
      setInvite(null);
      if (r.threadId) window.location.href = withBase(`/c/${encodeURIComponent(`dm:${r.threadId}`)}`);
      else setState("pending_out");
    } catch (e) {
      setInvite(null);
      setErr(u.friendErrors[e instanceof Error ? e.message : ""] ?? u.error);
    } finally {
      setBusy(false);
    }
  };
  // กลับจาก login/สมัครแล้ว: ตอบรับให้เองครั้งเดียว
  const ran = useRef(false);
  useEffect(() => {
    // เซิร์ฟเวอร์อาจไม่เห็นคุกกี้ (หน้ามาจาก cache/การนำทางฝั่ง client) → อ่านคุกกี้ของเราเองบนเครื่องด้วย
    const mine = document.cookie.split("; ").includes(`${INVITE_COOKIE}=${token}`);
    if (!(auto || mine) || ran.current || state === "login") return;
    ran.current = true;
    void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, token]);
  return (
    <>
      {state === "pending_out" ? (
        <p role="status" className="help">{u.requestSent}</p>
      ) : (
        <button className="btn btn-primary" onClick={go} disabled={busy} data-testid="invite-accept">
          {state === "friends" ? u.openChat : state === "pending_in" ? u.friendAccept : <><Icon name="user-plus" size={20} /> {u.acceptInvite}</>}
        </button>
      )}
      {err && <p className="err">{err}</p>}
    </>
  );
}
