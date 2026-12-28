/** #photo-multi: กติกาของหน้าดูก่อนส่ง (แยกจากหน้าจอให้ทดสอบได้) */
export const PHOTO_MAX = 10;
/** ในห้องแสดงไม่เกินกี่ช่อง · ที่เหลือ = "+N" บนช่องสุดท้าย */
export const GRID_MAX = 4;

export type PhotoState = "ready" | "up" | "done" | "failed";
export interface Photo {
  id: string;
  file: File;
  url: string;
  state: PhotoState;
  key?: string;
  error?: string;
}

/** รับเพิ่มได้กี่รูป + ตัดเกินไหม */
export function takePhotos<T>(have: number, files: T[]): { take: T[]; over: boolean } {
  const room = Math.max(0, PHOTO_MAX - have);
  return { take: files.slice(0, room), over: files.length > room };
}

export function movePhoto<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const i = list.findIndex((p) => p.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** ย่อ + อัปโหลด 1 รูปนานสุดเท่านี้ (รูป ≤ 1 MB บนเน็ตช้า ~30 วิ) · เกิน = ล้ม ให้กดลองใหม่ ไม่ค้าง "กำลังอัปโหลด" ตลอดไป */
export const UPLOAD_MAX_MS = 60_000;

/** รูปที่ต้องอัปโหลดรอบนี้ (สำเร็จแล้ว = ไม่ส่งซ้ำ) */
export const toUpload = (list: Photo[]) => list.filter((p) => p.state !== "done");

export function gridOf(n: number, open: boolean): { show: number; more: number } {
  return open || n <= GRID_MAX ? { show: n, more: 0 } : { show: GRID_MAX, more: n - GRID_MAX };
}
