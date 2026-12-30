"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { UI } from "@/i18n/ui";
import { Logo } from "./Logo";
import { useEscape } from "@/lib/use-escape";
import { BANNER_KEY, installMode, showBanner, type InstallMode } from "@/lib/install";
import { Icon, IconButton, iconButtonProps } from "./Icon";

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

function Guide({ u, kind, onClose }: { u: UI; kind: "ios" | "inapp" | "manual"; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEscape(true, onClose);
  return (
    <div className="install-sheet" role="dialog" aria-modal="true" aria-label={u.installApp} onClick={onClose}>
      <div className="card stack sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Logo size={48} app />
          <strong>{u.installApp}</strong>
        </div>
        {kind === "ios" && (
          <ol className="install-steps">
            <li>{u.installIosStep1} <Icon name="share" size={18} className="icon-inline" /></li>
            <li>{u.installIosStep2} <Icon name="plus" size={18} className="icon-inline" /></li>
          </ol>
        )}
        {kind === "inapp" && (
          <>
            <p style={{ margin: 0 }}>{u.installInApp}</p>
            <button
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.origin + "/chat/home");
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
        <div className="sheet-actions">
          <button className="btn" onClick={onClose}>{u.close}</button>
        </div>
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
          <Logo size={36} app />
          <span className="grow">{u.installBannerText}</span>
          <button className="btn-sm primary" onClick={install}>{u.installApp}</button>
          <button
            {...iconButtonProps(u.close, "glass", "sm")}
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
            <Icon name="x" size={18} />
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
      <IconButton name="download" label={u.installApp} className="install-icon" onClick={install} />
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
        <Logo size={40} app />
        <strong className="grow">{u.installApp}</strong>
        {mode === "installed" ? <span className="help">✓ {u.installDone}</span> : <button className="btn-sm primary" onClick={install}>{u.installApp}</button>}
      </div>
      {guide && <Guide u={u} kind={guide} onClose={closeGuide} />}
    </section>
  );
}
