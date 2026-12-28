import { stripImage } from "./strip-image";

/** รูปในแชท: ใช้ได้ทั้ง R2 และที่เก็บสำรอง */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** ย่อรูปฝั่ง client (≤ 1280px, ≤ 1 MB) ก่อนอัปโหลด — ประหยัดพื้นที่และไม่ต้องมี R2 ก็ทดสอบได้ */
export async function shrinkImage(file: File): Promise<Blob> {
  if (file.type === "image/gif") return cleanCopy(file);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    // ถอดรหัสไม่ได้ (เช่นรูปแปลก) → ส่งไฟล์เดิมถ้าไม่ใหญ่เกิน
    return cleanCopy(file);
  }
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height); // วาดใหม่ = ไม่มี EXIF/พิกัด
  bmp.close();
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", q));
    const out = blob && blob.type === "image/webp" ? blob : await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
    if (out && out.size <= MAX_IMAGE_BYTES) return out;
  }
  throw new Error("file_too_large");
}

/** ส่งไฟล์เดิมโดยไม่วาดใหม่ (GIF เคลื่อนไหว/ถอดรหัสไม่ได้) → ตัด EXIF/พิกัด/คอมเมนต์ก่อนออกจากเครื่อง (#photo-multi) */
async function cleanCopy(file: File): Promise<Blob> {
  const c = stripImage(new Uint8Array(await file.arrayBuffer()));
  if (!c) throw new Error("unsupported_type");
  if (c.data.byteLength > MAX_IMAGE_BYTES) throw new Error("file_too_large");
  return new Blob([c.data as BlobPart], { type: c.type });
}
