"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { GoogleButton } from "@/components/GoogleButton";
import { detectInApp } from "@/lib/in-app";

type Labels = { google: string; orEmail: string; email: string; sendLink: string; linkSent: string; generic: string; inAppNote: string };

export function LoginForm({ next, labels }: { next: string; labels: Labels }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [devLink, setDevLink] = useState<string | null>(null);
  const q = `?next=${encodeURIComponent(next)}`;
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(!!detectInApp(navigator.userAgent)), []);

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    try {
      const r = await api<{ devLink?: string }>("/chat/api/auth/email", { method: "POST", body: JSON.stringify({ email, next }) });
      setDevLink(r.devLink ?? null);
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="stack">
      <GoogleButton href={`/chat/api/auth/google/start${q}`} label={labels.google} />
      {inApp && <p className="help" data-testid="google-inapp-note" style={{ margin: 0 }}>{labels.inAppNote}</p>}
      <p className="divider">{labels.orEmail}</p>
      <form onSubmit={magicLink} className="stack">
        <label>
          {labels.email}
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={state === "busy"}>{labels.sendLink}</button>
      </form>
      {state === "sent" && <p role="status">{labels.linkSent}</p>}
      {devLink && <p className="help">DEV: <a href={devLink}>{devLink}</a></p>}
      {state === "error" && <p className="err" role="alert">{labels.generic}</p>}
    </div>
  );
}
