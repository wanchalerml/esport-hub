"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { withBase } from "@/lib/base-path";

export function PreviewLoginForm({ u }: { u: UI }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        const f = new FormData(e.currentTarget);
        const r = await fetch("/chat/api/auth/preview-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: f.get("email"), secret: f.get("secret"), next: "/" }),
        });
        if (!r.ok) return setErr(`${r.status} ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? ""}`);
        location.href = withBase(((await r.json()) as { next: string }).next || "/");
      }}
    >
      <label>E-mail<input name="email" type="email" required placeholder="tester1@example.test" /></label>
      <label>{u.previewSecret}<input name="secret" type="password" required autoComplete="off" /></label>
      <button className="btn btn-primary">{u.previewLoginTitle}</button>
      {err && <p className="err">{err}</p>}
    </form>
  );
}
