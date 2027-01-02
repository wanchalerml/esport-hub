"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { csrfToken } from "@/lib/api";
import { detectLang, UI_TO_LANG, type Lang } from "@/lib/translate-text";

/**
 * แปลข้อความ (#esport-translate)
 * (ก) Translator API ในเบราว์เซอร์ (Chrome on-device: ไม่ส่งข้อความออกเครื่อง ไม่กินโควตา)
 * (ข) ไม่มี → Worker เรา → Workers AI (ฟรี · cache ต่อข้อความในห้อง)
 * ต้นฉบับไม่เปลี่ยน (ผู้ส่งเห็นของตัวเองเหมือนเดิม) · ป้าย "แปลอัตโนมัติ" · แปลอัตโนมัติเฉพาะข้อความที่อยู่บนจอ
 */
const AUTO_KEY = "auto-translate";
export function readAutoDefault(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === "1";
  } catch {
    return false;
  }
}
export function writeAutoDefault(v: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, v ? "1" : "0");
  } catch {
    // ไม่มี storage = จำไม่ได้
  }
}
export function readRoomAuto(room: string): boolean {
  try {
    const v = localStorage.getItem(`${AUTO_KEY}:${room}`);
    return v === null ? readAutoDefault() : v === "1";
  } catch {
    return false;
  }
}
export function writeRoomAuto(room: string, v: boolean) {
  try {
    localStorage.setItem(`${AUTO_KEY}:${room}`, v ? "1" : "0");
  } catch {
    // ไม่มี storage
  }
}

type TranslatorLike = { translate: (t: string) => Promise<string> };
type TranslatorCtor = {
  availability?: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (o: { sourceLanguage: string; targetLanguage: string }) => Promise<TranslatorLike>;
};
const BROWSER_CODE: Partial<Record<Lang, string>> = { th: "th", ko: "ko", zh: "zh", ja: "ja", en: "en", ru: "ru", ar: "ar", vi: "vi" };

async function browserTranslate(text: string, source: Lang, target: Lang): Promise<string | null> {
  const T = (globalThis as unknown as { Translator?: TranslatorCtor }).Translator;
  const s = BROWSER_CODE[source];
  const t = BROWSER_CODE[target];
  if (!T || !s || !t) return null;
  // บางเครื่อง/headless API ค้าง → รอไม่เกิน 2 วิ แล้วไปทาง Worker
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 2000));
  const work = (async () => {
    try {
      const a = await T.availability?.({ sourceLanguage: s, targetLanguage: t });
      if (a && a !== "available") return null; // ไม่ดาวน์โหลดโมเดลเองโดยผู้ใช้ไม่รู้ตัว
      return await (await T.create({ sourceLanguage: s, targetLanguage: t })).translate(text);
    } catch {
      return null;
    }
  })();
  return Promise.race([work, timeout]);
}

export function TranslatableText({
  u,
  room,
  messageId,
  text,
  mine,
  locale,
  auto,
  render,
}: {
  u: UI;
  room: string;
  messageId: string;
  text: string;
  mine: boolean;
  locale: string;
  auto: boolean;
  render: (t: string) => React.ReactNode;
}) {
  const target = UI_TO_LANG[locale] ?? "en";
  const source = detectLang(text);
  const foreign = !mine && source !== "unknown" && source !== target;
  const [out, setOut] = useState<string | null>(null);
  const [fast, setFast] = useState(false);
  const [showOrig, setShowOrig] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  const box = useRef<HTMLDivElement | null>(null);

  const run = async (isAuto: boolean) => {
    if (state === "busy" || out) return;
    setState("busy");
    const local = await browserTranslate(text, source, target);
    if (local) {
      setOut(local);
      setState("idle");
      return;
    }
    try {
      const res = await fetch(`/chat/api/rooms/${encodeURIComponent(room)}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
        body: JSON.stringify({ message_id: messageId, target: locale, auto: isAuto }),
      });
      const r = (await res.json()) as { text?: string; fast?: boolean; error?: string };
      if (r.text) {
        setOut(r.text);
        setFast(!!r.fast);
        setState("idle");
      } else setState(r.error ?? "error");
    } catch {
      setState("error");
    }
  };

  // แปลอัตโนมัติเฉพาะตอนข้อความเลื่อนมาอยู่บนจอ
  useEffect(() => {
    if (!foreign || !auto || out || !box.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        void run(true);
      }
    });
    io.observe(box.current);
    return () => io.disconnect();
  }, [foreign, auto, out]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!foreign) return <>{render(text)}</>;
  const note: Record<string, string> = { translate_quota: u.translateQuota, auto_paused: u.autoPaused, translate_user_limit: u.translateUserLimit, too_long_to_translate: u.translateTooLong, translate_unsure: u.translateUnsure };
  const langName = (u.langNames as Record<string, string>)[source] ?? source;
  return (
    <div ref={box} className="tr-wrap">
      {out && !showOrig ? render(out) : render(text)}
      <div className="tr-bar" onClick={(e) => e.stopPropagation()}>
        {out ? (
          <>
            <span className="tr-tag">{fast ? u.translateFast : u.machineTranslated}</span>
            <span>{u.translatedFrom.replace("{lang}", langName)}</span> ·{" "}
            <button type="button" className="tr-link" onClick={() => setShowOrig((x) => !x)}>
              {showOrig ? u.showTranslation : u.showOriginal}
            </button>
          </>
        ) : (
          <button type="button" className="tr-link" disabled={state === "busy"} onClick={() => void run(false)}>
            {state === "busy" ? u.translating : u.translate}
          </button>
        )}
        {state !== "idle" && state !== "busy" && <span className="help"> · {note[state] ?? u.error}</span>}
      </div>
    </div>
  );
}
