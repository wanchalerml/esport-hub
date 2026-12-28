/**
 * #photo-multi (issue #207 PR 3): ตัดข้อมูลแฝงในรูป (EXIF · พิกัด · XMP · คอมเมนต์ · รูปซ่อนต่อท้ายไฟล์) โดยไม่ถอดรหัสภาพ
 * ใช้ทั้งในเครื่อง (GIF/รูปที่ย่อไม่ได้) และที่ server ทุกการอัปโหลด — หน้าเก่า/คำขอตรงก็ผ่านตัวนี้ · อ่านโครงสร้างไม่ได้ = null (ไม่รับ)
 */
export interface CleanImage {
  type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  data: Uint8Array;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function jpeg(b: Uint8Array): Uint8Array | null {
  const parts = [b.subarray(0, 2)];
  let i = 2;
  let scan = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd9) return scan ? join([...parts, b.subarray(i, i + 2)]) : null; // หลัง EOI = รูปซ่อน (MPF/วิดีโอ) → ทิ้ง
    if (i + 4 > b.length) return null;
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (end < i + 4 || end > b.length) return null;
    // APP0 (JFIF) · APP2 ICC (สี) · APP14 Adobe (สี) เท่านั้น · APP อื่น + COM ทิ้ง
    const keep = m === 0xe0 || m === 0xee || (m === 0xe2 && ascii(b, i + 4, 11) === "ICC_PROFILE") || !((m >= 0xe1 && m <= 0xef) || m === 0xfe);
    if (keep) parts.push(b.subarray(i, end));
    i = end;
    if (m === 0xda) {
      scan = true;
      const from = i;
      while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && b[i + 1] !== 0xff && (b[i + 1] < 0xd0 || b[i + 1] > 0xd7))) i++;
      if (i + 1 >= b.length) return join([...parts, b.subarray(from)]); // ไฟล์ขาดท้าย (ไม่มี EOI) แต่ยังแสดงได้
      parts.push(b.subarray(from, i));
    }
  }
  return null;
}

const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);
function png(b: Uint8Array): Uint8Array | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.subarray(0, 8)];
  for (let i = 8; i + 12 <= b.length; ) {
    const end = i + 12 + v.getUint32(i);
    if (end > b.length) return null;
    const t = ascii(b, i + 4, 4);
    if (i === 8 && t !== "IHDR") return null;
    if (PNG_KEEP.has(t)) parts.push(b.subarray(i, end));
    if (t === "IEND") return join(parts);
    i = end;
  }
  return null;
}

const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
function webp(b: Uint8Array): Uint8Array | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.slice(0, 12)];
  const limit = Math.min(b.length, 8 + v.getUint32(4, true));
  let picture = false;
  for (let i = 12; i + 8 <= limit; ) {
    const size = v.getUint32(i + 4, true);
    const end = Math.min(limit, i + 8 + size + (size & 1));
    if (i + 8 + size > limit) return null;
    const t = ascii(b, i, 4);
    if (WEBP_KEEP.has(t)) {
      const c = b.slice(i, end);
      if (t === "VP8X") c[8] &= ~0x0c; // ปิดธง EXIF (0x08) + XMP (0x04)
      else if (t === "VP8 " || t === "VP8L" || t === "ANMF") picture = true;
      parts.push(c);
    }
    i = end;
  }
  if (!picture) return null;
  const out = join(parts);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

function gif(b: Uint8Array): Uint8Array | null {
  if (b.length < 14) return null;
  const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skip = (i: number) => {
    while (i < b.length && b[i]) i += b[i] + 1;
    return i + 1;
  };
  let i = 13 + table(b[10]);
  const parts = [b.subarray(0, i)];
  let picture = false;
  while (i < b.length) {
    if (b[i] === 0x3b) return picture ? join([...parts, b.subarray(i, i + 1)]) : null;
    let end: number;
    let keep = true;
    if (b[i] === 0x2c) {
      end = skip(i + 11 + table(b[i + 9]));
      picture = true;
    } else if (b[i] === 0x21) {
      end = skip(i + 2);
      // เก็บ: ตัวควบคุมเฟรม + ตัววนซ้ำ · ทิ้ง: คอมเมนต์ · XMP · ข้อความ
      keep = b[i + 1] === 0xf9 || (b[i + 1] === 0xff && ["NETSCAPE2.0", "ANIMEXTS1.0"].includes(ascii(b, i + 3, 11)));
    } else return null;
    if (end > b.length) return null;
    if (keep) parts.push(b.subarray(i, end));
    i = end;
  }
  return null;
}

export function stripImage(b: Uint8Array): CleanImage | null {
  let type: CleanImage["type"];
  let data: Uint8Array | null;
  if (b[0] === 0xff && b[1] === 0xd8) [type, data] = ["image/jpeg", jpeg(b)];
  else if (b[0] === 0x89 && ascii(b, 1, 7) === "PNG\r\n\x1a\n") [type, data] = ["image/png", png(b)];
  else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") [type, data] = ["image/webp", webp(b)];
  else if (/^GIF8[79]a$/.test(ascii(b, 0, 6))) [type, data] = ["image/gif", gif(b)];
  else return null;
  return data && { type, data };
}
