"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";

type Props = { t: Dict; token: string; version: string; locale: "th" | "en"; agree: string; decline: string };

export function ParentDecision({ t, token, version, locale, agree, decline }: Props) {
  const [done, setDone] = useState<null | "granted" | "deleted">(null);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);

  async function decide(decision: "grant" | "deny") {
    setBusy(true);
    try {
      const r = await api<{ status: "granted" | "deleted"; devWithdrawLink?: string }>("/chat/api/consent/parent", {
        method: "POST",
        body: JSON.stringify({ token, decision, version, locale }),
      });
      setDone(r.status);
      setDevLink(r.devWithdrawLink ?? null);
    } catch {
      setErr(true);
    }
    setBusy(false);
  }

  if (done === "granted")
    return (
      <>
        <p role="status">{t.consentGranted}</p>
        {devLink && <p className="help">DEV: <a href={devLink}>{devLink}</a></p>}
      </>
    );
  if (done === "deleted") return <p role="status">{t.consentDeleted}</p>;
  return (
    <div className="stack">
      <button className="btn btn-primary" disabled={busy} onClick={() => decide("grant")}>{agree}</button>
      <button className="btn" disabled={busy} onClick={() => decide("deny")}>{decline}</button>
      {err && <p className="err" role="alert">{t.linkInvalid}</p>}
    </div>
  );
}
