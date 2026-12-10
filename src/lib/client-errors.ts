"use client";
/**
 * #client-error-log: ส่ง error ที่ผู้ใช้เจอเข้า /chat/api/client-errors อัตโนมัติ (ไม่รอผล · ไม่ทำให้หน้าพังเพิ่ม)
 * ส่งแค่ รหัส + กลุ่ม + หน้า + เวอร์ชันแอป + MIME/ขนาดไฟล์ + HTTP status + ตำแหน่งโค้ด — ห้ามส่งเนื้อหาข้อความ/ไฟล์/เสียง/เบอร์/token
 * กันสแปมในเครื่อง: รหัสเดิมซ้ำใน 10 วิ = ไม่ส่ง · ไม่เกิน 20 ครั้งต่อการเปิดหน้า (เซิร์ฟเวอร์จำกัดต่อผู้ใช้อีกชั้น)
 */
import { csrfToken } from "./api";

export type ClientErrorArea = "voice" | "voice_play" | "file" | "image" | "message" | "call" | "js" | "other";
export interface ClientErrorEvent {
  area: ClientErrorArea;
  code: string;
  mime?: string | null;
  size?: number | null;
  status?: number | null;
  src?: string | null;
}

const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const MAX_PER_PAGE = 20;
const DEDUPE_MS = 10_000;
let sent = 0;
const last = new Map<string, number>();

/** รหัสจากข้อความ error ของเรา (เช่น "file_type_not_allowed") · ข้อความอื่น/ภาษาคน = "unknown" (ไม่ส่งข้อความอิสระ) */
export function errorCode(e: unknown, fallback = "unknown"): string {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return /^[a-z0-9_.:-]{1,64}$/.test(m) ? m : fallback;
}

export function reportClientError(ev: ClientErrorEvent): void {
  try {
    if (typeof window === "undefined" || sent >= MAX_PER_PAGE) return;
    const csrf = csrfToken();
    if (!csrf) return; // ยังไม่ล็อกอิน (เซิร์ฟเวอร์ต้องมีผู้ใช้เพื่อทำ hash/จำกัดต่อคน)
    const key = `${ev.area}:${ev.code}`;
    const now = Date.now();
    if ((last.get(key) ?? 0) > now - DEDUPE_MS) return;
    last.set(key, now);
    sent++;
    const body = JSON.stringify({
      area: ev.area,
      code: ev.code,
      page: location.pathname,
      app_version: BUILD,
      mime: ev.mime ?? null,
      size: ev.size ?? null,
      status: ev.status ?? null,
      src: ev.src ?? null,
    });
    void fetch("/chat/api/client-errors", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrf }, body, keepalive: true, credentials: "same-origin" }).catch(() => {});
  } catch {
    // ไม่มี fetch/ออฟไลน์ — ปล่อย
  }
}

/** ชื่อชนิด error ของ JS (TypeError ฯลฯ) — ไม่ใช้ข้อความ error (อาจมีข้อมูลผู้ใช้) */
export function jsErrorName(e: unknown): string {
  const n = e instanceof Error ? e.name : "";
  return /^[A-Za-z]{1,40}$/.test(n) ? n.toLowerCase() : "unknown";
}
/** ไฟล์ .js:บรรทัด:คอลัมน์ จาก stack/ที่มา (ตัด origin/query) */
export function jsSrc(file?: string | null, line?: number | null, col?: number | null): string | null {
  const base = file?.split("?")[0].split("/").pop();
  if (!base || !/\.js$/.test(base)) return null;
  return [base, line || null, col || null].filter(Boolean).join(":");
}
export function stackSrc(e: unknown): string | null {
  const s = e instanceof Error ? e.stack ?? "" : "";
  const m = s.match(/\/([A-Za-z0-9._-]+\.js)(?:\?[^:\s)]*)?:(\d+):(\d+)/);
  return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}
