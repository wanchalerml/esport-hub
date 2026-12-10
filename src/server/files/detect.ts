/**
 * ตรวจชนิดไฟล์แนบ (#esport-files) — ดูจาก magic bytes ไม่เชื่อนามสกุล/Content-Type
 * อนุญาต: pdf · txt · csv · docx · xlsx · pptx · mp3 · m4a (รูปใช้ทางรูปเดิม)
 * ห้าม: โปรแกรม/สคริปต์ (exe apk msi bat cmd ps1 sh js jar scr …) · มีมาโคร (docm xlsm pptm / vbaProject.bin) · html/svg · zip/rar/7z
 */
export const FILE_TYPES = {
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
} as const;
export type FileExt = keyof typeof FILE_TYPES;
export const FILE_EXTS = Object.keys(FILE_TYPES) as FileExt[];

/** นามสกุลที่ปฏิเสธทันที (แม้เนื้อไฟล์จะดูปลอดภัย) */
export const BLOCKED_EXTS = new Set([
  "exe", "apk", "msi", "bat", "cmd", "ps1", "sh", "js", "mjs", "jar", "scr", "com", "vbs", "wsf", "lnk", "dll", "app", "dmg", "deb", "rpm", "bin", "iso",
  "docm", "xlsm", "pptm", "dotm", "xltm", "potm", "html", "htm", "xhtml", "svg", "xml", "hta", "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "cab",
]);

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.slice(from, from + len));

/**
 * ชื่อไฟล์ภายใน zip จาก central directory (ที่ Office ใช้อ่านจริง) — O(จำนวนไฟล์) ไม่ไล่ทุกไบต์ (CPU 10 ms ของ Workers Free)
 * null = โครงสร้าง zip เสีย
 */
function zipNames(b: Uint8Array, limit = 5000): string[] | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder();
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) !== 0x06054b50) continue;
    const count = dv.getUint16(i + 10, true);
    let off = dv.getUint32(i + 16, true);
    const names: string[] = [];
    for (let k = 0; k < count; k++) {
      if (k >= limit || off + 46 > b.length || dv.getUint32(off, true) !== 0x02014b50) return null;
      const n = dv.getUint16(off + 28, true);
      const extra = dv.getUint16(off + 30, true);
      const comment = dv.getUint16(off + 32, true);
      if (off + 46 + n > b.length) return null;
      names.push(dec.decode(b.subarray(off + 46, off + 46 + n)));
      off += 46 + n + extra + comment;
    }
    return names;
  }
  return null;
}

function looksText(b: Uint8Array): boolean {
  if (b.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true } as unknown as TextDecoderConstructorOptions).decode(b);
  } catch {
    return false;
  }
  const head = new TextDecoder().decode(b.slice(0, 2048)).toLowerCase();
  // HTML/SVG/สคริปต์ที่แฝงมาเป็น .txt/.csv
  return !/<\s*(html|script|svg|iframe|object|embed)\b|<!doctype/.test(head);
}

/** คืนนามสกุลที่ตรวจได้จริง หรือ null = ไม่อนุญาต */
export function detectFile(bytes: Uint8Array, claimedExt: string): FileExt | null {
  const ext = claimedExt.toLowerCase();
  if (BLOCKED_EXTS.has(ext) || !(FILE_EXTS as string[]).includes(ext)) return null;
  const b = bytes;
  if (b.length < 4) return ext === "txt" || ext === "csv" ? (looksText(b) ? (ext as FileExt) : null) : null;
  // โปรแกรม/สคริปต์ที่ปลอมนามสกุล
  if ((b[0] === 0x4d && b[1] === 0x5a) || ascii(b, 0, 4) === "\x7fELF" || ascii(b, 0, 2) === "#!" || (b[0] === 0xca && b[1] === 0xfe)) return null;
  switch (ext) {
    case "pdf":
      return ascii(b, 0, 5) === "%PDF-" ? "pdf" : null;
    case "txt":
    case "csv":
      return looksText(b) ? ext : null;
    case "docx":
    case "xlsx":
    case "pptx": {
      if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04)) return null;
      const names = zipNames(b);
      if (!names || !names.includes("[Content_Types].xml")) return null; // zip ธรรมดา = ห้าม
      if (names.some((n) => /vbaProject\.bin$|\.(exe|dll|js|vbs|bat|cmd|ps1|jar|scr|lnk|hta|html?)$/i.test(n))) return null; // มาโคร/ไฟล์แฝง
      const part = ext === "docx" ? "word/" : ext === "xlsx" ? "xl/" : "ppt/";
      return names.some((n) => n.startsWith(part)) ? ext : null;
    }
    case "mp3":
      return ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) ? "mp3" : null;
    case "m4a":
      return ascii(b, 4, 4) === "ftyp" && /^(M4A |M4B |mp42|isom|iso2|mp41)$/.test(ascii(b, 8, 4)) ? "m4a" : null;
  }
  return null;
}

/** ชื่อไฟล์ปลอดภัย: ตัดพาธ/อักขระควบคุม/อักขระสั่ง shell · ≤ 120 ตัว · บังคับนามสกุลที่ตรวจได้ */
export function safeFileName(raw: string, ext: FileExt): string {
  const base = raw.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").replace(/\.[^.]*$/, "").trim().slice(0, 100) || "file";
  return `${base}.${ext}`;
}

export const extOf = (name: string) => (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "").toLowerCase();

/**
 * ข้อความเสียง (#esport-voice-msg): Opus ใน WebM/Ogg (Chrome/Firefox/Android) หรือ AAC ใน MP4 (Safari/iPhone)
 * WebM ต้องเป็นเสียงล้วน (มี A_OPUS · ไม่มี track วิดีโอ V_*) · Ogg ต้องมี OpusHead · MP4 ใช้กฎ m4a เดิม (+ brand ของ Safari)
 */
export const VOICE_TYPES = { webm: "audio/webm", ogg: "audio/ogg", m4a: "audio/mp4" } as const;
export type VoiceExt = keyof typeof VOICE_TYPES;
export function detectVoice(bytes: Uint8Array): VoiceExt | null {
  const b = bytes;
  if (b.length < 32) return null;
  const head = new TextDecoder("latin1").decode(b.subarray(0, Math.min(b.length, 8192)));
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    if (!head.includes("webm") || !head.includes("A_OPUS") || /V_(VP8|VP9|AV1|MPEG4)/.test(head)) return null;
    return "webm";
  }
  if (ascii(b, 0, 4) === "OggS") return head.includes("OpusHead") ? "ogg" : null;
  if (ascii(b, 4, 4) === "ftyp" && /^(M4A |M4B |mp42|isom|iso2|iso5|iso6|mp41|dash)$/.test(ascii(b, 8, 4))) {
    // #voice-msg-fail: ดู track จริงใน moov (hdlr = soun/vide) ไม่ดูรายชื่อ brand ใน ftyp —
    // Chrome (Android อัด AAC) ใส่ "vp09" ใน compatible brands เสมอแม้เป็นเสียงล้วน → ของเดิมปัดตกทุกไฟล์
    const t = mp4Tracks(b);
    return t.audio && !t.video ? "m4a" : null;
  }
  return null;
}

/** เดินกล่องชั้นบนของ MP4 หา moov แล้วอ่าน handler_type ของทุก track (hdlr: size·type·ver/flags·pre_defined·handler) */
function mp4Tracks(b: Uint8Array): { audio: boolean; video: boolean } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let off = 0;
  while (off + 8 <= b.length) {
    let size = dv.getUint32(off);
    const type = ascii(b, off + 4, 4);
    let hdr = 8;
    if (size === 1) {
      if (off + 16 > b.length) break;
      const big = dv.getBigUint64(off + 8);
      if (big > BigInt(b.length)) break;
      size = Number(big);
      hdr = 16;
    } else if (size === 0) size = b.length - off;
    if (size < hdr) break;
    if (type === "moov") {
      const end = Math.min(b.length, off + size);
      let audio = false, video = false;
      for (let i = off + hdr; i + 16 <= end; i++) {
        if (b[i] !== 0x68 || ascii(b, i, 4) !== "hdlr") continue; // 'h'
        const h = ascii(b, i + 12, 4);
        if (h === "soun") audio = true;
        else if (h === "vide") video = true;
      }
      return { audio, video };
    }
    off += size;
  }
  return { audio: false, video: false };
}
