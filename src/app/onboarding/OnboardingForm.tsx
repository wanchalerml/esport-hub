"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";

type Props = {
  t: Dict;
  u: UI;
  beta: boolean;
  next: string;
  hasBirthDate: boolean;
  defaults: { username: string; display_name: string; country_zone: string };
  zones: { code: string; name: string }[];
};

export function OnboardingForm({ t, u, beta, next, hasBirthDate, defaults, zones }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    try {
      const me = await api<{ account_status: string }>("/chat/api/me/onboarding", {
        method: "POST",
        body: JSON.stringify({
          birth_date: f.get("birth_date") || null,
          country_zone: f.get("country_zone"),
          username: f.get("username"),
          display_name: f.get("display_name"),
          accept_legal: f.get("accept_legal") === "on",
          beta_code: f.get("beta_code") || null,
        }),
      });
      window.location.href = withBase(me.account_status === "pending_consent" ? "/consent" : next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "generic");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {!hasBirthDate && (
        <label>
          {t.birthDate}
          <input type="date" name="birth_date" required max={today} />
          <span className="help">{t.birthDateHelp}</span>
        </label>
      )}
      <label>
        {t.countryZone}
        <select name="country_zone" defaultValue={defaults.country_zone} required>
          {zones.map((z) => <option key={z.code} value={z.code}>{z.name}</option>)}
        </select>
        <span className="help">{t.countryZoneHelp}</span>
      </label>
      <label>
        {t.username}
        <input
          name="username"
          required
          pattern="[a-z0-9_]{3,24}"
          maxLength={24}
          defaultValue={defaults.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onInput={(e) => {
            // ตัวพิมพ์ใหญ่ → เล็กอัตโนมัติ (ตรงกับข้อความ a-z 0-9 _ และฝั่ง server)
            const el = e.currentTarget;
            if (el.value !== el.value.toLowerCase()) el.value = el.value.toLowerCase();
          }}
        />
        <span className="help">{t.usernameHelp}</span>
      </label>
      <label>
        {t.displayName}
        <input name="display_name" maxLength={40} defaultValue={defaults.display_name} />
      </label>
      {beta && (
        <label>
          {u.betaCode}
          <input name="beta_code" required autoComplete="off" placeholder="BETA-XXXXXXXXXX" />
          <span className="help">{u.betaNote} · <a href="/chat/waitlist">{u.joinWaitlist}</a></span>
        </label>
      )}
      <p className="help">{t.safetyNote}</p>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontWeight: 400 }}>
        <input type="checkbox" name="accept_legal" required style={{ width: "auto", minHeight: 0, margin: "4px 0 0" }} />
        <span>
          {u.acceptLegal} — <a href="/chat/terms" target="_blank">{u.terms}</a> · <a href="/chat/privacy" target="_blank">{u.privacy}</a> ·{" "}
          <a href="/chat/guidelines" target="_blank">{u.guidelines}</a>
        </span>
      </label>
      {error && <p className="err" role="alert">{u.safetyErrors[error] ?? t.errors[error as keyof Dict["errors"]] ?? `${t.errors.generic} (${error})`}</p>}
      <button className="btn btn-primary" disabled={busy}>{t.save}</button>
    </form>
  );
}
