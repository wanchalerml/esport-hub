"use client";
import { useEffect, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { sttPairConsent, sttPairConsentFor } from "@/consent/stt-pairs";
import { ts } from "@/lib/text-size";

/** ข้อความยินยอม (#stt-correct) — ร่าง th/en เท่านั้น (ภาษาอื่นแสดง en + บอกว่ามีแค่ th/en) */
export function ConsentText({ u, locale }: { u: UI; locale: string }) {
  const c = sttPairConsentFor(locale);
  return (
    <>
      <strong>{c.title}</strong>
      {sttPairConsent().draft && <span className="badge">{u.sttPairDraft}</span>}
      {locale !== "th" && locale !== "en" && <p className="help" style={{ margin: 0 }}>{u.sttPairLegalLang}</p>}
      <ul className="stt-consent-body">
        {c.body.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </>
  );
}

const LATER_KEY = "stt-pair-later";
const LATER_MS = 30 * 86_400_000;
export const askedRecently = () => {
  try {
    return Date.now() - Number(localStorage.getItem(LATER_KEY) ?? 0) < LATER_MS;
  } catch {
    return false;
  }
};

/** แผ่นถามหลังแก้คำ (ครั้งแรก): ยินยอม = เก็บคู่นี้ทันที · ไว้ทีหลัง = ไม่ถามอีก 30 วัน */
export function SttPairAsk({ u, onAgree, onClose }: { u: UI; onAgree: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const locale = typeof document !== "undefined" ? document.documentElement.lang || "th" : "th";
  const c = sttPairConsentFor(locale);
  return (
    <div className="support-notice stack stt-consent" data-testid="stt-pair-ask" onClick={(e) => e.stopPropagation()}>
      <ConsentText u={u} locale={locale} />
      <div className="row" style={{ gap: 8 }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          data-testid="stt-pair-agree"
          onClick={async () => {
            setBusy(true);
            try {
              await api("/chat/api/stt-pairs/consent", { method: "PUT", body: JSON.stringify({ on: true, consent_version: sttPairConsent().version }) });
              await onAgree();
            } finally {
              setBusy(false);
            }
          }}
        >
          {c.agree}
        </button>
        <button
          type="button"
          className="btn-sm"
          onClick={() => {
            try {
              localStorage.setItem(LATER_KEY, String(Date.now()));
            } catch {
              // ไม่มี storage
            }
            onClose();
          }}
        >
          {u.sttPairLater}
        </button>
      </div>
    </div>
  );
}

type Status = { enabled: boolean; minor: boolean; available: boolean; consented: boolean; consent_version: string; pairs: number };

/** หน้าตั้งค่า > ความเป็นส่วนตัว: สถานะ · ยินยอม · ถอน = ลบทั้งหมด (ถอนได้เสมอแม้สวิตช์ปิด) */
export function SttPairSettings({ u, locale }: { u: UI; locale: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    api<Status>("/chat/api/stt-pairs/consent")
      .then(setS)
      .catch(() => setS(null));
  useEffect(() => {
    void load();
  }, []);
  if (!s || (!s.enabled && !s.consented && s.pairs === 0)) return null; // ปิดอยู่และไม่มีอะไรเก็บ = ไม่ต้องแสดง
  const run = async (on: boolean) => {
    setErr(null);
    setNote(null);
    try {
      const r = await api<{ deleted?: number }>("/chat/api/stt-pairs/consent", { method: "PUT", body: JSON.stringify({ on, consent_version: s.consent_version }) });
      if (!on) setNote(u.sttPairWithdrawn.replace("{n}", String(r.deleted ?? 0)));
      await load();
    } catch {
      setErr(u.error);
    }
  };
  return (
    <section className="card stack solid" style={{ marginTop: 12 }} data-testid="stt-pair-settings">
      <h2 style={{ margin: 0, fontSize: ts(16) }}>{u.sttPairTitle}</h2>
      <p className="help" style={{ margin: 0 }} data-testid="stt-pair-state">
        {s.consented ? u.sttPairOn.replace("{n}", String(s.pairs)) : s.minor ? u.sttPairMinor : !s.enabled ? u.sttPairDisabled : u.sttPairOff}
      </p>
      {s.available && !s.consented && (
        <>
          <ConsentText u={u} locale={locale} />
          <button type="button" className="btn btn-primary" data-testid="stt-pair-agree" onClick={() => void run(true)}>
            {sttPairConsentFor(locale).agree}
          </button>
        </>
      )}
      {(s.consented || s.pairs > 0) && (
        <button type="button" className="btn-sm danger" data-testid="stt-pair-withdraw" onClick={() => void run(false)}>
          {u.sttPairWithdraw}
        </button>
      )}
      {note && <p className="help" role="status" style={{ margin: 0 }}>{note}</p>}
      {err && <p className="err">{err}</p>}
    </section>
  );
}
