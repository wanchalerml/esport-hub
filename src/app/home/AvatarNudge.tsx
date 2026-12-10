"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

const KEY = "arena.avatarNudge.skip";

/** #avatar-fix ข: ชวนใช้รูป Google (คนเดิมที่เป็นตัวอักษร) · ข้าม = ไม่ถามอีกในเครื่องนี้ · ใช้รูป = avatar_mode google */
export function AvatarNudge({ u, photo }: { u: UI; photo: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(localStorage.getItem(KEY) !== "1");
    } catch {
      setShow(true);
    }
  }, []);
  if (!show) return null;
  const skip = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    setShow(false);
  };
  return (
    <div className="banner avatar-nudge" role="status" data-testid="avatar-nudge" style={{ display: "flex", gap: 12, alignItems: "center" }}>
      <img src={photo} alt="" width={40} height={40} referrerPolicy="no-referrer" style={{ borderRadius: "50%", flex: "none" }} onError={skip} />
      <span className="grow">{u.avatarNudge}</span>
      <button type="button" className="btn btn-primary" onClick={async () => {
        await api("/chat/api/me/avatar-mode", { method: "PUT", body: JSON.stringify({ mode: "google" }) }).catch(() => null);
        skip();
        location.reload();
      }}>{u.avatarNudgeUse}</button>
      <button type="button" className="btn" onClick={skip}>{u.avatarNudgeSkip}</button>
    </div>
  );
}
