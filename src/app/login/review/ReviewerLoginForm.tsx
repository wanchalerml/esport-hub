"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { csrfToken } from "@/lib/api";
import { withBase } from "@/lib/base-path";

export function ReviewerLoginForm({ u }: { u: UI }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        const f = new FormData(e.currentTarget);
        const r = await fetch("/chat/api/auth/reviewer-login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, // มีเซสชันค้างของคนอื่นในเครื่อง = ต้องมี csrf (ไม่มีเซสชัน = ไม่ถูกตรวจ)
          body: JSON.stringify({ email: f.get("email"), password: f.get("password") }),
        }).catch(() => null);
        setBusy(false);
        if (!r?.ok) return setErr(r?.status === 429 ? u.reviewerLoginRate : u.reviewerLoginDenied);
        const next = ((await r.json()) as { next: string }).next || "/home";
        location.href = next.startsWith("https://") ? next : withBase(next); // https:// = ไปเปิดเซสชัน shell ก่อน (สัญญา v1r)
      }}
    >
      <label>
        {u.reviewerEmail}
        <input name="email" type="email" required autoComplete="username" />
      </label>
      <label>
        {u.reviewerPassword}
        <input name="password" type="password" required autoComplete="current-password" maxLength={256} />
      </label>
      <button className="btn btn-primary" disabled={busy}>
        {u.reviewerLoginTitle}
      </button>
      {err && <p className="err">{err}</p>}
    </form>
  );
}
