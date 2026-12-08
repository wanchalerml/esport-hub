"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";

export function ConsentRequestForm({ t, sentTo, sendsLeft }: { t: Dict; sentTo: string | null; sendsLeft: number }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">(sentTo ? "sent" : "idle");
  const [err, setErr] = useState<string | null>(null);
  const [devLink, setDevLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    setErr(null);
    try {
      const r = await api<{ devLink?: string }>("/chat/api/consent/request", { method: "POST", body: JSON.stringify({ parent_email: email }) });
      setDevLink(r.devLink ?? null);
      setState("sent");
    } catch (x) {
      setErr(x instanceof Error ? x.message : "generic");
      setState("idle");
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {state === "sent" && <p role="status">{t.consentSent} {sentTo && `(${sentTo})`}</p>}
      <label>
        {t.parentEmail}
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button className="btn btn-primary" disabled={state === "busy" || sendsLeft <= 0}>
        {t.sendToParent} ({sendsLeft})
      </button>
      {devLink && <p className="help">DEV: <a href={devLink}>{devLink}</a></p>}
      {err && <p className="err" role="alert">{t.errors[err as keyof Dict["errors"]] ?? t.errors.generic}</p>}
    </form>
  );
}
