"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Labels = { google: string; discord: string; orEmail: string; email: string; sendLink: string; linkSent: string; generic: string };

export function LoginForm({ next, disabled, labels }: { next: string; disabled: boolean; labels: Labels }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const callback = () => {
    const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/home";
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
  };

  async function oauth(provider: "google" | "discord") {
    setState("busy");
    const { error } = await createClient().auth.signInWithOAuth({ provider, options: { redirectTo: callback() } });
    if (error) setState("error");
  }

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    const { error } = await createClient().auth.signInWithOtp({ email, options: { emailRedirectTo: callback() } });
    setState(error ? "error" : "sent");
  }

  const off = disabled || state === "busy";
  return (
    <div className="stack">
      <button className="btn" onClick={() => oauth("google")} disabled={off}>{labels.google}</button>
      <button className="btn" onClick={() => oauth("discord")} disabled={off}>{labels.discord}</button>
      <p className="divider">{labels.orEmail}</p>
      <form onSubmit={magicLink} className="stack">
        <label>
          {labels.email}
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={off}>{labels.sendLink}</button>
      </form>
      {state === "sent" && <p role="status">{labels.linkSent}</p>}
      {state === "error" && <p className="err" role="alert">{labels.generic}</p>}
    </div>
  );
}
