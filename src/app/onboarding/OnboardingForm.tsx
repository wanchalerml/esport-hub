"use client";
import { useActionState } from "react";
import { completeOnboarding, type OnboardingState } from "@/app/actions";
import type { Dict } from "@/i18n/dict";

type Props = {
  t: Dict;
  hasBirthDate: boolean;
  defaults: { username: string; display_name: string; country_zone: string };
  zones: { code: string; name: string }[];
};

export function OnboardingForm({ t, hasBirthDate, defaults, zones }: Props) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(completeOnboarding, undefined);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={action} className="stack">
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
      {state?.error && (
        <p className="err" role="alert">{t.errors[state.error as keyof Dict["errors"]] ?? t.errors.generic}</p>
      )}
      <button className="btn btn-primary" disabled={pending}>{t.save}</button>
    </form>
  );
}
