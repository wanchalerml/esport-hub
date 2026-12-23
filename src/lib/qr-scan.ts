/**
 * สแกน QR เพิ่มเพื่อน (#qr-scan-ios · Kelvin 9 ธ.ค. "iPhone scan qr ไม่ได้")
 * สาเหตุเดิม: ใช้ BarcodeDetector อย่างเดียว — Safari/WebKit (iPhone ทุกเบราว์เซอร์) ไม่มี → ขึ้น "ใช้แอปกล้องแทน" ทุกครั้ง
 * ตอนนี้: มี BarcodeDetector ใช้ต่อ · ไม่มี → ถอดเฟรมจากกล้องด้วย jsQR (Apache-2.0 · bundle บนเว็บเราเอง โหลดเมื่อกดสแกนเท่านั้น)
 * + ทางสำรอง "เลือกรูป QR" ถอดจากรูป (ใช้ได้แม้ไม่อนุญาตกล้อง)
 * รับเฉพาะลิงก์เชิญของเรา: arena.aaiixz.com/f/<token> · app.aaiixz.com/chat/f/<token> · origin ของหน้านี้ (/f หรือ /chat/f)
 */

import { decodeRgba } from "./qr-invite";

export { inviteToken } from "./qr-invite";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

/** ตัวถอด: BarcodeDetector (Chrome/Android) ถ้ามีและรองรับ qr_code · ไม่งั้น jsQR */
export async function makeDecoder(): Promise<(src: HTMLVideoElement | ImageBitmap | HTMLImageElement) => Promise<string[]>> {
  const BD = (globalThis as unknown as { BarcodeDetector?: DetectorCtor & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (BD) {
    const formats = await BD.getSupportedFormats?.().catch(() => [] as string[]);
    if (!formats || formats.includes("qr_code")) {
      const det = new BD({ formats: ["qr_code"] });
      return async (src) => (await det.detect(src).catch(() => [])).map((c) => c.rawValue);
    }
  }
  const jsQR = (await import("jsqr")).default;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return async (src) => {
    const w = "videoWidth" in src ? src.videoWidth : src.width;
    const h = "videoHeight" in src ? src.videoHeight : src.height;
    if (!ctx || !w || !h) return [];
    // ย่อให้ด้านยาว ≤ 1024 (เร็วพอบน iPhone · QR ยังอ่านได้)
    const k = Math.min(1, 1024 / Math.max(w, h));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const r = decodeRgba(jsQR, ctx.getImageData(0, 0, canvas.width, canvas.height));
    return r ? [r] : [];
  };
}

/** ถอดจากรูปที่ผู้ใช้เลือก */
export async function decodeFile(file: Blob): Promise<string[]> {
  const decode = await makeDecoder();
  const bmp = await createImageBitmap(file).catch(() => null);
  if (bmp) {
    try {
      return await decode(bmp);
    } finally {
      bmp.close();
    }
  }
  // Safari เก่าที่ createImageBitmap(Blob) ใช้ไม่ได้ → <img>
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await decode(img);
  } catch {
    return [];
  } finally {
    URL.revokeObjectURL(url);
  }
}
