"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { withBase } from "@/lib/base-path";
import { AgeConfirmLine } from "@/components/AgeConfirmLine";

type Props = {
  t: Dict;
  u: UI;
  beta: boolean;
  next: string;
  defaults: { username: string; display_name: string; country_zone: string };
  zones: { code: string; name: string }[];
};

export function OnboardingForm({ t, u, beta, next, defaults, zones }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const f = new FormData(e.currentTarget);
    try {
      const me = await api<{ account_status: string }>("/chat/api/me/onboarding", {
        method: "POST",
        body: JSON.stringify({
          country_zone: f.get("country_zone"),
          username: f.get("username"),
          display_name: f.get("display_name"),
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
      {error && <p className="err" role="alert">{u.safetyErrors[error] ?? t.errors[error as keyof Dict["errors"]] ?? `${t.errors.generic} (${error})`}</p>}
      <button className="btn btn-primary" disabled={busy}>{t.save}</button>
      {/* #arena-no-age-step-ก: ไม่ถามวันเกิด/ไม่มีช่องติ๊ก — การเข้าใช้ = ยืนยันอายุ + ยอมรับข้อกำหนด */}
      <AgeConfirmLine u={u} />
    </form>
  );
}
