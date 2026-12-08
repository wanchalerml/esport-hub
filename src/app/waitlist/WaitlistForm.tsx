"use client";
import { useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

export function WaitlistForm({ u, emailLabel }: { u: UI; emailLabel: string }) {
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (done) return <p role="status">{u.waitlistDone}</p>;
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        try {
          await api("/chat/api/waitlist", { method: "POST", body: JSON.stringify({ email: f.get("email"), zone: "th", consent: f.get("consent") === "on" }) });
          setDone(true);
        } catch (x) {
          setErr(`${u.error} (${x instanceof Error ? x.message : ""})`);
        }
      }}
    >
      <label>{emailLabel}<input name="email" type="email" required /></label>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
        <input type="checkbox" name="consent" required style={{ width: "auto", minHeight: 0, margin: "4px 0 0" }} /> {u.waitlistConsent}
      </label>
      <button className="btn btn-primary">{u.joinWaitlist}</button>
      {err && <p className="err">{err}</p>}
    </form>
  );
}
