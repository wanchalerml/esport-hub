/**
 * #chat-video-p2p (issue #265): ส่งไฟล์วิดีโอตรงระหว่างเครื่องผ่าน WebRTC data channel — ไม่มีไบต์ของไฟล์ผ่านเซิร์ฟเวอร์ของเรา
 * ส่งทีละช่วง 4 MB: [ชิ้นละ 16 KB …] แล้วตามด้วย {h: SHA-256 ของช่วง} · ผู้รับตรวจก่อนเก็บ (ไม่ต้องถือไฟล์ทั้งก้อนในหน่วยความจำ)
 */

export const SEG = 4 * 1024 * 1024;
export const CHUNK = 16 * 1024;
const HIGH = 1024 * 1024;

/** ยี่ห้อ ftyp ที่เป็นวิดีโอ (รูป HEIC/AVIF และเสียง M4A ใช้โครงเดียวกัน จึงต้องระบุ) */
const MP4 = /^(isom|iso[2-9a-c]|mp4[12]|avc1|dash|M4V[ HP]|MSNV|mmp4|hvc1|hev1|3g[p2].|f4v )$/;

/** ชนิดจริงจากไบต์หัวไฟล์ · null = ไม่ใช่วิดีโอที่รับ */
export function sniffVideo(b: Uint8Array): "video/mp4" | "video/quicktime" | "video/webm" | null {
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (s(4, 8) === "ftyp") {
    const brand = s(8, 12);
    return brand === "qt  " ? "video/quicktime" : MP4.test(brand) ? "video/mp4" : null;
  }
  // EBML + DocType (42 82) = webm เท่านั้น (mkv ไม่รับ)
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return /\x42\x82[\x80-\xff]webm/.test(s(4, 80)) ? "video/webm" : null;
  return null;
}
export const VIDEO_EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

const hex = async (b: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");

/** ตัวรับ: ต่อชิ้น → ตรวจ SHA-256 ทีละช่วง → ตรวจชนิดจากช่วงแรก → ครบขนาดพอดีจึงได้ไฟล์ */
export class VideoReceiver {
  got = 0;
  private seg: Uint8Array<ArrayBuffer>;
  private at = 0;
  private kept = 0;
  private parts: Blob[] = [];
  private type: string | null = null;
  private chain: Promise<void> = Promise.resolve();
  private dead = false;
  constructor(
    private size: number,
    private done: (file: Blob) => void,
    private bad: () => void,
  ) {
    this.seg = this.fresh();
  }
  private fresh() {
    return new Uint8Array(Math.max(0, Math.min(SEG, this.size - this.got)));
  }
  private fail() {
    if (this.dead) return;
    this.dead = true;
    this.parts = [];
    this.bad();
  }
  push(d: ArrayBuffer | string) {
    if (this.dead) return;
    if (typeof d !== "string") {
      if (this.at + d.byteLength > this.seg.length) return this.fail();
      this.seg.set(new Uint8Array(d), this.at);
      this.at += d.byteLength;
      this.got += d.byteLength;
      return;
    }
    const seg = this.seg;
    let h: unknown;
    try {
      h = (JSON.parse(d) as { h?: unknown }).h;
    } catch {
      return this.fail();
    }
    if (!seg.length || this.at !== seg.length) return this.fail();
    this.at = 0;
    this.seg = this.fresh();
    this.chain = this.chain.then(async () => {
      if (this.dead) return;
      if (h !== (await hex(seg))) return this.fail();
      if (!this.type && !(this.type = sniffVideo(seg))) return this.fail();
      this.parts.push(new Blob([seg]));
      this.kept += seg.length;
      if (this.kept === this.size) {
        this.dead = true;
        this.done(new Blob(this.parts, { type: this.type }));
        this.parts = [];
      }
    });
  }
}

export interface SendPort {
  bufferedAmount: number;
  send(d: ArrayBufferView<ArrayBuffer> | string): void;
}
/** ตัวส่ง: รอเมื่อ bufferedAmount สูง · คืน false = ถูกหยุดกลางทาง */
export async function pumpVideo(file: Blob, ch: SendPort, o: { drained: () => Promise<void>; stopped: () => boolean; progress: (sent: number) => void }): Promise<boolean> {
  for (let at = 0; at < file.size; at += SEG) {
    const seg = new Uint8Array(await file.slice(at, at + SEG).arrayBuffer());
    const h = await hex(seg);
    for (let i = 0; i < seg.length; i += CHUNK) {
      while (ch.bufferedAmount > HIGH && !o.stopped()) await o.drained();
      if (o.stopped()) return false;
      ch.send(seg.subarray(i, i + CHUNK));
      o.progress(at + Math.min(seg.length, i + CHUNK) - ch.bufferedAmount);
    }
    ch.send(JSON.stringify({ h }));
  }
  while (ch.bufferedAmount > 0 && !o.stopped()) {
    await o.drained();
    o.progress(file.size - ch.bufferedAmount);
  }
  return !o.stopped();
}
