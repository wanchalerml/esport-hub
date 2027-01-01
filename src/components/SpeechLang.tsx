"use client";
import { useState } from "react";
import { LOCALE_NAMES, locales, type Locale } from "@/i18n/dict";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";
import { ts } from "@/lib/text-size";

/** #stt-spoken-lang: ตั้งค่า > ภาษา · ภาษาที่พูดในข้อความเสียง (ใช้ถอดเสียง · แยกจากภาษาเมนู) · ค่าเริ่ม = อัตโนมัติ */
export function SpeechLangSetting({ u, initial }: { u: UI; initial: Locale | null }) {
  const [lang, setLang] = useState(initial);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (next: Locale | null) => {
    const old = lang;
    setLang(next);
    setNote(null);
    try {
      await api("/chat/api/me/speech-lang", { method: "PUT", body: JSON.stringify({ lang: next }) });
      setNote({ ok: true, text: u.speechLang.saved });
    } catch {
      setLang(old);
      setNote({ ok: false, text: u.error });
    }
  };
  return (
    <section className="card stack" style={{ marginTop: 12 }}>
      <h2 style={{ margin: 0, fontSize: ts(16) }} id="speech-lang-h">{u.speechLang.title}</h2>
      <select aria-labelledby="speech-lang-h" aria-describedby="speech-lang-d" value={lang ?? ""} style={{ minHeight: 44 }} data-testid="speech-lang" onChange={(e) => void save((e.target.value || null) as Locale | null)}>
        <option value="">{u.speechLang.auto}</option>
        {locales.map((l) => (
          <option key={l} value={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <p className="help" style={{ margin: 0 }} id="speech-lang-d">{u.speechLang.help}</p>
      {note && <p className={note.ok ? "help" : "err"} role="status" style={{ margin: 0 }}>{note.text}</p>}
    </section>
  );
}
