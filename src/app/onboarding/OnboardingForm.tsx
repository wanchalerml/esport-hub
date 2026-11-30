"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";

type Props = {
  t: Dict;
  next: string;
  hasBirthDate: boolean;
  defaults: { username: string; display_name: string; country_zone: string };
  zones: { code: string; name: string }[];
};

export function OnboardingForm({ t, next, hasBirthDate, defaults, zones }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    try {
      const me = await api<{ account_status: string }>("/api/me/onboarding", {
        method: "POST",
        body: JSON.stringify({
          birth_date: f.get("birth_date") || null,
          country_zone: f.get("country_zone"),
          username: f.get("username"),
          display_name: f.get("display_name"),
        }),
      });
      window.location.href = me.account_status === "pending_consent" ? "/consent" : next;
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
        <input name="username" required pattern="[A-Za-z0-9_]{3,24}" defaultValue={defaults.username} autoComplete="username" />
        <span className="help">{t.usernameHelp}</span>
      </label>
      <label>
        {t.displayName}
        <input name="display_name" maxLength={40} defaultValue={defaults.display_name} />
      </label>
      <p className="help">{t.safetyNote}</p>
      {error && <p className="err" role="alert">{t.errors[error as keyof Dict["errors"]] ?? t.errors.generic}</p>}
      <button className="btn btn-primary" disabled={busy}>{t.save}</button>
    </form>
  );
}
