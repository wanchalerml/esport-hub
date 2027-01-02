/** #chat-video-p2p: ตรวจไบต์หัวไฟล์ · ส่งเป็นชิ้น + SHA-256 ทีละช่วง · คุม bufferedAmount */
import { describe, expect, it } from "vitest";
import { CHUNK, pumpVideo, SEG, sniffVideo, VideoReceiver } from "../src/lib/p2p-video";

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const mp4 = (brand = "isom") => ascii(`\0\0\0\x20ftyp${brand}\0\0\x02\0`);
const webm = (doc: string) => Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 0x42, 0x82, 0x80 + doc.length, ...ascii(doc), 0, 0]);
function fileOf(size: number, head = mp4()) {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i += 997) b[i] = i % 251;
  b.set(head);
  return b;
}
/** ต่อท่อส่ง → รับ ในเครื่อง · edit = แก้ข้อมูลระหว่างทาง */
async function pipe(bytes: Uint8Array<ArrayBuffer>, size = bytes.length, edit?: (d: ArrayBuffer | string, n: number) => ArrayBuffer | string) {
  let out: Blob | null = null;
  let bad = 0;
  let n = 0;
  let max = 0;
  const rx = new VideoReceiver(size, (b) => (out = b), () => bad++);
  const ch = {
    bufferedAmount: 0,
    send(d: ArrayBufferView<ArrayBuffer> | string) {
      const raw = typeof d === "string" ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
      if (typeof d !== "string") this.bufferedAmount += d.byteLength;
      max = Math.max(max, this.bufferedAmount);
      rx.push(edit ? edit(raw, n++) : raw);
    },
  };
  const progress: number[] = [];
  const ok = await pumpVideo(new Blob([bytes]), ch, { drained: async () => void (ch.bufferedAmount = 0), stopped: () => false, progress: (x) => progress.push(x) });
  for (let i = 0; i < 100 && !out && !bad; i++) await new Promise((r) => setTimeout(r, 10));
  return { ok, out: out as Blob | null, bad, max, progress };
}

describe("ชนิดไฟล์จากไบต์หัวไฟล์", () => {
  it("รับ mp4 / มือถือ 3gp4 / mov / webm", () => {
    for (const b of ["isom", "iso5", "mp42", "avc1", "3gp4", "M4V ", "hvc1"]) expect(sniffVideo(mp4(b))).toBe("video/mp4");
    expect(sniffVideo(mp4("qt  "))).toBe("video/quicktime");
    expect(sniffVideo(webm("webm"))).toBe("video/webm");
  });
  it("ไม่รับรูป HEIC/AVIF · เสียง M4A · mkv · html · zip · ไฟล์ว่าง", () => {
    for (const b of ["heic", "mif1", "avif", "M4A ", "xxxx"]) expect(sniffVideo(mp4(b))).toBeNull();
    for (const b of [webm("matroska"), ascii("<!doctype html>"), ascii("PK\x03\x04aaaaaaaa"), new Uint8Array()]) expect(sniffVideo(b)).toBeNull();
  });
});

describe("ส่งเป็นชิ้น", () => {
  it("ไฟล์หลายช่วง ไม่ลงตัว = ได้ไบต์เดิมทุกตัว · บัฟเฟอร์ไม่บวม · ความคืบหน้าถึงขนาดเต็ม", async () => {
    const src = fileOf(SEG * 2 + CHUNK + 123);
    const r = await pipe(src);
    expect([r.ok, r.bad, r.out?.size, r.out?.type]).toEqual([true, 0, src.length, "video/mp4"]);
    const same = new Uint8Array(await crypto.subtle.digest("SHA-256", await r.out!.arrayBuffer())).join() === new Uint8Array(await crypto.subtle.digest("SHA-256", src)).join();
    expect(same).toBe(true);
    expect(r.max).toBeLessThanOrEqual(1024 * 1024 + CHUNK);
    expect(r.progress.at(-1)).toBe(src.length);
  });
  it("ขนาดพอดี 1 ช่วง · เล็กกว่า 1 ชิ้น", async () => {
    for (const n of [SEG, 100]) expect((await pipe(fileOf(n))).out?.size).toBe(n);
  });
  it("ข้อมูลเพี้ยน 1 ไบต์ · นามสกุลปลอม · ส่งเกิน/ขาดจากที่บอก = ไม่ได้ไฟล์", async () => {
    const flip = await pipe(fileOf(CHUNK * 3), undefined, (d, n) => {
      if (n !== 1 || typeof d === "string") return d;
      new Uint8Array(d)[5] ^= 1;
      return d;
    });
    expect([flip.out, flip.bad]).toEqual([null, 1]);
    for (const r of [await pipe(fileOf(5000, ascii("<!doctype html><script>"))), await pipe(fileOf(5000), 4000), await pipe(fileOf(5000), 6000)]) expect([r.out, r.bad]).toEqual([null, 1]);
  });
});
