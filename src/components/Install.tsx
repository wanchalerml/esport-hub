"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { UI } from "@/i18n/ui";
import { BANNER_KEY, installMode, showBanner, type InstallMode } from "@/lib/install";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// เก็บ beforeinstallprompt ทันทีที่ bundle โหลด (โมดูลนี้ถูก import จาก RegisterSW ใน layout ทุกหน้า)
let deferred: BIP | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BIP;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installedNow = true;
    deferred = null;
    emit();
  });
}
export const installCapture = true;

function snapshot(): InstallMode {
  if (typeof window === "undefined") return "manual";
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return installMode({ ua: navigator.userAgent, standalone, installed: installedNow, hasPrompt: !!deferred, maxTouchPoints: navigator.maxTouchPoints });
}

function useInstall() {
  const mode = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    snapshot,
    () => "installed" as InstallMode, // SSR: ไม่แสดงจนกว่าจะรู้ฝั่ง client
  );
  const [guide, setGuide] = useState<"ios" | "inapp" | "manual" | null>(null);
  const install = useCallback(async () => {
    if (mode === "prompt" && deferred) {
      const d = deferred;
      deferred = null;
      await d.prompt().catch(() => {});
      const c = await d.userChoice.catch(() => null);
      if (c?.outcome === "accepted") installedNow = true;
      emit();
      return;
    }
    if (mode === "ios" || mode === "inapp" || mode === "manual") setGuide(mode);
  }, [mode]);
  return { mode, install, guide, closeGuide: () => setGuide(null) };
}

function readDismissed(): number | null {
  try {
    const v = localStorage.getItem(BANNER_KEY);
    return v ? Number(v) || null : null;
  } catch {
    return null;
  }
}

function ShareIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: "-3px" }}>
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8" />
    </svg>
  );
}

function Guide({ u, kind, onClose }: { u: UI; kind: "ios" | "inapp" | "manual"; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.installApp} onClick={onClose}>
      <div className="card stack" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <img src="/icons/icon-192.png" alt="" width={48} height={48} style={{ borderRadius: 12 }} />
          <strong>{u.installApp}</strong>
        </div>
        {kind === "ios" && (
          <ol className="install-steps">
            <li>{u.installIosStep1} <ShareIcon /></li>
            <li>{u.installIosStep2} <span aria-hidden>➕</span></li>
          </ol>
        )}
        {kind === "inapp" && (
          <>
            <p style={{ margin: 0 }}>{u.installInApp}</p>
            <button
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.origin + "/home");
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? u.copied : u.copyLink}
            </button>
          </>
        )}
        {kind === "manual" && <p style={{ margin: 0 }}>{u.installManual}</p>}
        <button className="btn" onClick={onClose}>{u.close}</button>
      </div>
    </div>
  );
}

/** แถบบนสุดของ /home — ปิดได้ จำไว้ 7 วัน */
export function InstallBanner({ u }: { u: UI }) {
  const { mode, install, guide, closeGuide } = useInstall();
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setDismissedAt(readDismissed());
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <>
      {showBanner(mode, dismissedAt, Date.now()) && (
        <div className="install-banner" role="region" aria-label={u.installApp}>
          <img src="/icons/icon-192.png" alt="" width={36} height={36} />
          <span className="grow">{u.installBannerText}</span>
          <button className="btn-sm primary" onClick={install}>{u.installApp}</button>
          <button
            className="btn-sm"
            aria-label={u.close}
            onClick={() => {
              const now = Date.now();
              try {
                localStorage.setItem(BANNER_KEY, String(now));
              } catch {
                // ไม่มี storage = ปิดแค่รอบนี้
              }
              setDismissedAt(now);
            }}
          >
            ✕
          </button>
        </div>
      )}
      {guide && <Guide u={u} kind={guide} onClose={closeGuide} />}
    </>
  );
}

/** ไอคอนใน header ทุกหน้าหลังล็อกอิน */
export function InstallIcon({ u }: { u: UI }) {
  const { mode, install, guide, closeGuide } = useInstall();
  if (mode === "installed" || mode === "manual") return null;
  return (
    <>
      <button className="btn-sm install-icon" aria-label={u.installApp} title={u.installApp} onClick={install}>
        📲
      </button>
      {guide && <Guide u={u} kind={guide} onClose={closeGuide} />}
    </>
  );
}

/** แถวในหน้าตั้งค่า — แสดงเสมอ (ติดตั้งแล้ว = บอกสถานะ) */
export function InstallRow({ u }: { u: UI }) {
  const { mode, install, guide, closeGuide } = useInstall();
  return (
    <section className="card stack install-row" style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <img src="/icons/icon-192.png" alt="" width={40} height={40} style={{ borderRadius: 10 }} />
        <strong className="grow">{u.installApp}</strong>
        {mode === "installed" ? <span className="help">✓ {u.installDone}</span> : <button className="btn-sm primary" onClick={install}>{u.installApp}</button>}
      </div>
      {guide && <Guide u={u} kind={guide} onClose={closeGuide} />}
    </section>
  );
}
