"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

/** ใครส่งคำขอเป็นเพื่อนได้ (#esport-friends) */
export function FriendPolicy({ u, initial }: { u: UI; initial: string }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  return (
    <label className="stack" style={{ display: "block" }}>
      <strong>{u.friendPolicy}</strong>
      <select
        value={v}
        onChange={async (e) => {
          const p = e.target.value;
          setV(p);
          setSaved(false);
          await api("/chat/api/me/friend-policy", { method: "PUT", body: JSON.stringify({ policy: p }) });
          setSaved(true);
        }}
      >
        <option value="everyone">{u.policyEveryone}</option>
        <option value="same_server">{u.policySameServer}</option>
        <option value="nobody">{u.policyNobody}</option>
      </select>
      {saved && <span className="help"> ✓</span>}
    </label>
  );
}
