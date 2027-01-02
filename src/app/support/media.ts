"use client";
/** ไฟล์สำหรับผู้ช่วย (#esport-ai-media): ย่อรูปในเครื่อง · จับภาพนิ่งจากกล้อง · อัปโหลด */
import { csrfToken } from "@/lib/api";

export type MediaKind = "image" | "frame" | "pdf" | "text";
/** #kool-voice-short: ถามจากโหมดคุยด้วยเสียง — เซิร์ฟเวอร์ส่ง event "say" (ใจความสั้นสำหรับพูด) มาก่อนคำตอบเต็ม */
export type AskVoice = {
  onSay: (say: string) => void;
  /** แท็กอารมณ์ของคำตอบ (มาก่อน say) — ขอโทษ/ปลอบ = เสียงปกติ (#ixzy-voice) */
  onEmotion?: (emotion: string) => void;
  /** AI เริ่มค้นเว็บ (server_tool_use) — โหมดเสียงพูดประโยคคั่นหนึ่งครั้ง (#kool-voice-short I) */
  onSearching?: () => void;
  /** คำตอบถูกตัดเพราะชนเพดาน token — โหมดเสียงพูดบอกว่า "ยังมีต่อ" (#kool-voice-short2) */
  onCutoff?: (note: string) => void;
  /** คำตอบเต็มที่สตรีมมาแล้ว (สะสม) — การ์ดคำตอบเต็มในหน้าคุยเสียง (#kool-voice-short D) */
  onFull?: (full: string) => void;
  /** ผู้ใช้พูดแทรก → ตัดสตรีม (#kool-voice-short F) */
  signal?: AbortSignal;
};
export type Uploaded = { id: string; kind: MediaKind; name: string; pages: number | null; url: string | null };
export const IMAGE_MAX_PX = 1568;
export const FRAME_MAX_PX = 1024;
const TEXT_EXT = ["txt", "csv", "md", "json"];

/** ชนิดไฟล์ที่ผู้ช่วยอ่านได้ (null = ยังอ่านไม่ได้) */
export function kindOf(f: File): MediaKind | null {
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  if (/^image\/(jpeg|png|webp)$/.test(f.type) || ["jpg", "jpeg", "png", "webp"].includes(ext)) return "image";
  if (f.type === "application/pdf" || ext === "pdf") return "pdf";
  if (TEXT_EXT.includes(ext)) return "text";
  return null;
}

async function toJpeg(src: CanvasImageSource, w: number, h: number, max: number, q = 0.85): Promise<Blob> {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; // PNG โปร่งใส → พื้นขาว
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("media_failed"))), "image/jpeg", q));
}

/** ย่อรูปให้ด้านยาว ≤ 1568px (ตามที่ Claude แนะนำ) · ลบ EXIF/ตำแหน่งไปในตัว (วาดใหม่บน canvas) */
export async function shrinkImage(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f).catch(() => null);
  if (!bmp) throw new Error("file_unreadable");
  try {
    return await toJpeg(bmp, bmp.width, bmp.height, IMAGE_MAX_PX);
  } finally {
    bmp.close();
  }
}

/** ภาพนิ่ง 1 เฟรมจากวิดีโอ (≤ 1024px) */
export function grabFrame(v: HTMLVideoElement): Promise<Blob> {
  return toJpeg(v, v.videoWidth || 640, v.videoHeight || 480, FRAME_MAX_PX, 0.8);
}

export async function uploadMedia(kind: MediaKind, name: string, body: Blob): Promise<Uploaded> {
  const res = await fetch(`/chat/api/support/media?kind=${kind}&name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": body.type || "application/octet-stream", "x-csrf-token": csrfToken() }, body });
  const data = (await res.json().catch(() => ({}))) as Uploaded & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "media_failed");
  return data;
}

export const ackMediaNotice = () => fetch("/chat/api/support/media/notice", { method: "POST", headers: { "x-csrf-token": csrfToken() } }).then((r) => r.ok);
