"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

/** ลบบัญชีตัวเอง (พิมพ์ DELETE ยืนยัน) — ใช้ทั้งหน้าตั้งค่าและ /account/delete (#play-account-pages) */
export function DeleteAccountForm({ u }: { u: UI }) {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <div className="inline" data-testid="delete-account-form">
      <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" aria-label="DELETE" />
      <button
        className="btn-sm danger"
        disabled={confirm !== "DELETE" || busy}
        onClick={async () => {
          setBusy(true);
          setErr(false);
          try {
            await api("/chat/api/me/delete", { method: "POST", body: JSON.stringify({ confirm }) });
            window.location.href = withBase("/account/delete?done=1");
          } catch {
            setErr(true);
            setBusy(false);
          }
        }}
      >
        {u.deleteAccount}
      </button>
      {err && <p className="err">{u.error}</p>}
    </div>
  );
}
