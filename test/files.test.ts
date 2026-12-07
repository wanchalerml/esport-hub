/** #esport-files: ตรวจชนิดจาก magic bytes · ชื่อไฟล์ปลอดภัย · DO เก็บแบบ chunk · ซ่อนข้อความ = ลบไฟล์ · หมดอายุ · ผู้เยาว์ · เพดาน · ปิดรายห้อง · HTTP headers */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { detectFile, extOf, safeFileName } from "../src/server/files/detect";
import { fileLimits, mayReceiveFile, storageCapBytes } from "../src/server/services/files";
import { startDm } from "../src/server/services/dm";
import { exportMyData } from "../src/server/services/privacy";
import * as S from "../src/server/services/servers";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const enc = (s: string) => new TextEncoder().encode(s);
const ORIGIN = "https://example.com";

/** zip แบบ stored (มี local headers + central directory) สำหรับจำลอง docx/xlsx/pptx */
function zip(names: string[]): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  const u16 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  for (const name of names) {
    const off = parts.length;
    const nb = [...enc(name)];
    const data = [...enc("<x/>")];
    u32(parts, 0x04034b50); u16(parts, 20); u16(parts, 0); u16(parts, 0); u16(parts, 0); u16(parts, 0);
    u32(parts, 0); u32(parts, data.length); u32(parts, data.length); u16(parts, nb.length); u16(parts, 0);
    parts.push(...nb, ...data);
    u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0);
    u32(central, 0); u32(central, data.length); u32(central, data.length); u16(central, nb.length); u16(central, 0); u16(central, 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, off);
    central.push(...nb);
  }
  const cdOff = parts.length;
  const out = [...parts, ...central];
  u32(out, 0x06054b50); u16(out, 0); u16(out, 0); u16(out, names.length); u16(out, names.length);
  u32(out, central.length); u32(out, cdOff); u16(out, 0);
  return new Uint8Array(out);
}
const DOCX = zip(["[Content_Types].xml", "_rels/.rels", "word/document.xml"]);
const PDF = enc("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

async function rpcErr(fn: () => Promise<unknown>) {
  try {
    await fn();
    return "no_error";
  } catch (e) {
    return (e as Error).message;
  }
}
async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
async function headers(uid: string) {
  const s = await createSession(ctxOf(uid), uid);
  return { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: ORIGIN };
}
async function upload(uid: string, room: string, name: string, body: Uint8Array) {
  return SELF.fetch(`${ORIGIN}/api/files?room=${encodeURIComponent(room)}&name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { ...(await headers(uid)), "Content-Type": "application/octet-stream" },
    body,
  });
}
async function dmPair() {
  const a = await mkUser();
  const b = await mkUser();
  await befriend(a, b);
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  return { a, b, room, stub: env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)) };
}

describe("ตรวจชนิดไฟล์จากเนื้อไฟล์ (ไม่เชื่อนามสกุล)", () => {
  it("ชนิดที่อนุญาตผ่าน", () => {
    expect(detectFile(PDF, "pdf")).toBe("pdf");
    expect(detectFile(enc("hello สวัสดี\n"), "txt")).toBe("txt");
    expect(detectFile(enc("a,b\n1,2\n"), "csv")).toBe("csv");
    expect(detectFile(DOCX, "docx")).toBe("docx");
    expect(detectFile(zip(["[Content_Types].xml", "xl/workbook.xml"]), "xlsx")).toBe("xlsx");
    expect(detectFile(zip(["[Content_Types].xml", "ppt/presentation.xml"]), "pptx")).toBe("pptx");
    expect(detectFile(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0]), "mp3")).toBe("mp3");
    expect(detectFile(new Uint8Array([0, 0, 0, 0x20, ...enc("ftypM4A "), 0, 0, 0, 0]), "m4a")).toBe("m4a");
  });

  it("โปรแกรมเปลี่ยนนามสกุล · นามสกุลต้องห้าม · มาโคร · zip ธรรมดา · html/svg ในไฟล์ข้อความ = ปฏิเสธ", () => {
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);
    for (const ext of ["pdf", "txt", "docx", "mp3"]) expect(detectFile(exe, ext)).toBeNull();
    expect(detectFile(enc("#!/bin/sh\nrm -rf /\n"), "txt")).toBeNull();
    for (const ext of ["exe", "apk", "msi", "bat", "cmd", "ps1", "sh", "js", "jar", "scr", "docm", "xlsm", "pptm", "html", "svg", "zip", "rar", "7z"]) {
      expect(detectFile(PDF, ext)).toBeNull();
    }
    expect(detectFile(zip(["[Content_Types].xml", "word/document.xml", "word/vbaProject.bin"]), "docx")).toBeNull();
    expect(detectFile(zip(["[Content_Types].xml", "word/document.xml", "evil.exe"]), "docx")).toBeNull();
    expect(detectFile(zip(["readme.txt"]), "docx")).toBeNull();
    expect(detectFile(DOCX, "xlsx")).toBeNull(); // ส่วนไม่ตรงชนิด
    expect(detectFile(enc("<!DOCTYPE html><script>alert(1)</script>"), "txt")).toBeNull();
    expect(detectFile(enc("<svg onload=alert(1)>"), "csv")).toBeNull();
    expect(detectFile(PDF, "docx")).toBeNull();
    expect(detectFile(new Uint8Array([0xff, 0xfe, 0, 0x41]), "txt")).toBeNull(); // ไม่ใช่ UTF-8
  });

  it("ชื่อไฟล์: ตัดพาธ/อักขระควบคุม · บังคับนามสกุลจริง", () => {
    expect(safeFileName("../../etc/passwd.pdf", "pdf")).toBe("passwd.pdf");
    expect(safeFileName('a"<b>|c.exe', "pdf")).toBe("abc.pdf");
    expect(safeFileName("C:\\x\\รายงาน.docx", "docx")).toBe("รายงาน.docx");
    expect(extOf("x.PDF")).toBe("pdf");
  });
});

describe("DO เก็บไฟล์ (chunk ≤ 1 MB)", () => {
  it("ไฟล์ > 1 MB แบ่ง chunk แล้วประกอบกลับครบ · ข้อความมีการ์ดไฟล์ · ส่ง key ของคนอื่น/ห้องอื่นไม่ได้", async () => {
    const { a, b, room, stub } = await dmPair();
    const data = new Uint8Array(2.5 * 1024 * 1024);
    for (let i = 0; i < data.length; i += 4096) data[i] = (i / 4096) % 251;
    const key = `file/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.pdf`;
    const meta = await stub.putFile(room, key, { author: a, name: "big.pdf", ext: "pdf", ttlMs: 86_400_000 }, data.buffer);
    expect(meta).toMatchObject({ key, name: "big.pdf", size: data.length, gone: false });
    const got = await stub.getFile(key);
    expect(new Uint8Array(got!.data)).toEqual(data);
    // b ส่ง key ของ a ไม่ได้
    expect(await rpcErr(() => stub.sendMessage(room, b, { attachments: [key] }))).toContain("invalid_attachment");
    const m = await stub.sendMessage(room, a, { attachments: [key] });
    expect(m.files?.[0]).toMatchObject({ key, name: "big.pdf" });
    // key ปลอมห้องอื่น
    expect(await rpcErr(() => stub.putFile(room, `file/dm/other/${a}/x.pdf`, { author: a, name: "x.pdf", ext: "pdf", ttlMs: 1000 }, new ArrayBuffer(4)))).toContain("invalid_attachment");
  }, 30_000);

  it("ลบ (ซ่อน) ข้อความ = ลบเนื้อไฟล์ (การ์ดแสดงว่าถูกลบ) · ไฟล์หมดอายุ = ดาวน์โหลดไม่ได้", async () => {
    const { a, room, stub } = await dmPair();
    const key = `file/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.txt`;
    await stub.putFile(room, key, { author: a, name: "x.txt", ext: "txt", ttlMs: 86_400_000 }, enc("hi").buffer as ArrayBuffer);
    const m = await stub.sendMessage(room, a, { attachments: [key] });
    expect(await stub.hideMessage(m.id, a, false)).toBe(true);
    expect(await stub.getFile(key)).toBeNull();

    const k2 = `file/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.txt`;
    await stub.putFile(room, k2, { author: a, name: "old.txt", ext: "txt", ttlMs: -1 }, enc("old").buffer as ArrayBuffer);
    expect(await stub.getFile(k2)).toBeNull();
  });

  it("ลบบัญชี/ล้างข้อมูลผู้เขียน = ลบไฟล์ · ส่งออกข้อมูล (PDPA) มีรายการไฟล์", async () => {
    const { a, room, stub } = await dmPair();
    const key = `file/${room.replace(":", "/")}/${a}/${crypto.randomUUID()}.csv`;
    await stub.putFile(room, key, { author: a, name: "scores.csv", ext: "csv", ttlMs: 86_400_000 }, enc("a,b").buffer as ArrayBuffer);
    await stub.sendMessage(room, a, { attachments: [key] });
    const exp = (await exportMyData(ctxOf(a))) as unknown as { messages: { files: { name: string; download: string | null }[] }[] };
    expect(JSON.stringify(exp)).toContain("scores.csv");
    await stub.purgeAuthor(a);
    expect(await stub.getFile(key)).toBeNull();
  });
});

describe("กติกาผู้เยาว์ / เพดาน / ปิดรายห้อง (ผ่าน HTTP)", () => {
  it("อัปโหลด + ดาวน์โหลด: headers ปลอดภัย (attachment · nosniff · CSP sandbox) · คนนอกห้องโหลดไม่ได้", async () => {
    const { a, b, room } = await dmPair();
    const r = await upload(a, room, "รายงาน.pdf", PDF);
    expect(r.status).toBe(201);
    const meta = (await r.json()) as { key: string; name: string };
    expect(meta.name).toBe("รายงาน.pdf");
    const d = await SELF.fetch(`${ORIGIN}/api/files/${meta.key}`, { headers: await headers(b) });
    expect(d.status).toBe(200);
    expect(d.headers.get("Content-Disposition")).toMatch(/^attachment;/);
    expect(d.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(d.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(d.headers.get("Content-Type")).toBe("application/pdf");
    expect(new Uint8Array(await d.arrayBuffer())).toEqual(PDF);
    const outsider = await mkUser();
    expect((await SELF.fetch(`${ORIGIN}/api/files/${meta.key}`, { headers: await headers(outsider) })).status).toBe(403);
    expect((await SELF.fetch(`${ORIGIN}/api/files/${meta.key}`)).status).toBe(401);
  });

  it("ชนิดต้องห้าม = 415 · ใหญ่เกิน = 413 · บัญชีใหม่ < 24 ชม. = 403", async () => {
    const { a, room } = await dmPair();
    expect((await upload(a, room, "game.exe", new Uint8Array([0x4d, 0x5a, 0, 0]))).status).toBe(415);
    expect((await upload(a, room, "fake.pdf", new Uint8Array([0x4d, 0x5a, 0, 0]))).status).toBe(415);
    const big = new Uint8Array(fileLimits(env).maxBytes + 1);
    big.set(PDF);
    expect((await upload(a, room, "big.pdf", big)).status).toBe(413);
    const fresh = await mkUser({ fresh: true });
    const c = await mkUser();
    await befriend(fresh, c);
    const r2 = `dm:${await startDm(ctxOf(fresh), c)}`;
    const res = await upload(fresh, r2, "a.pdf", PDF);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("new_account_files");
  });

  it("เพดานต่อคน/วัน = 429", async () => {
    const { a, room } = await dmPair();
    const day = new Date().toISOString().slice(0, 10);
    await env.DB.prepare("INSERT INTO file_usage_daily (day, user_id, bytes, files) VALUES (?, ?, ?, 1)").bind(day, a, fileLimits(env).dailyBytes).run();
    expect((await upload(a, room, "x.pdf", PDF)).status).toBe(429);
  });

  it("พื้นที่รวมเต็ม (เพดาน ≤ 4.5 GB ใต้ 5 GB ฟรี) = 507 storage_full ทั้งไฟล์และรูป · รูปใน DO นับรวมพื้นที่", async () => {
    expect(storageCapBytes(env)).toBeLessThanOrEqual(4.5 * 1024 ** 3);
    expect(storageCapBytes({ ...env, FILE_STORAGE_CAP_GB: "99" })).toBe(4.5 * 1024 ** 3);
    const { a, room } = await dmPair();
    const img = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const putImg = async () =>
      SELF.fetch(`${ORIGIN}/api/upload?room=${encodeURIComponent(room)}`, { method: "POST", headers: { ...(await headers(a)), "Content-Type": "image/png" }, body: img });
    const used = async () => (await env.DB.prepare("SELECT bytes FROM file_storage WHERE id = 1").first<{ bytes: number }>())!.bytes;
    const before = await used();
    expect((await putImg()).status).toBe(201);
    // test มี R2 จำลอง → รูปไป R2 ไม่นับ · production ไม่มี R2 → นับ (ตรวจใน e2e/wa-mode ข้อ 3)
    if (!env.MEDIA) expect(await used()).toBe(before + img.length);
    await env.DB.prepare("UPDATE file_storage SET bytes = ? WHERE id = 1").bind(storageCapBytes(env)).run();
    const r = await upload(a, room, "x.pdf", PDF);
    expect(r.status).toBe(507);
    expect(((await r.json()) as { error: string }).error).toBe("storage_full");
    if (!env.MEDIA) expect((await putImg()).status).toBe(507);
    await env.DB.prepare("UPDATE file_storage SET bytes = ? WHERE id = 1").bind(before).run();
  });

  it("เจ้าของปิดแนบไฟล์ในห้อง = 403 files_disabled · สมาชิกแก้ค่าไม่ได้", async () => {
    const owner = await mkUser();
    const sid = await S.createServer(ctxOf(owner), { name: "Files Srv", country_zone: "th" });
    const ch = (await S.listChannels(ctxOf(owner), sid))[0];
    expect(ch.allow_files).toBe(1);
    await S.updateChannel(ctxOf(owner), ch.id, { allow_files: false });
    const res = await upload(owner, `channel:${ch.id}`, "x.pdf", PDF);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("files_disabled");
    await S.updateChannel(ctxOf(owner), ch.id, { allow_files: true });
    expect((await upload(owner, `channel:${ch.id}`, "x.pdf", PDF)).status).toBe(201);
  });

  it("ผู้เยาว์รับไฟล์เฉพาะจากเพื่อน/เซิร์ฟเวอร์เดียวกัน · ผู้ใหญ่รับได้", async () => {
    const teen = await mkUser({ birth: birthForAge(15) });
    const stranger = await mkUser();
    const friend = await mkUser();
    await befriend(teen, friend);
    expect(await mayReceiveFile(ctxOf(teen), teen, stranger)).toBe(false);
    expect(await mayReceiveFile(ctxOf(teen), teen, friend)).toBe(true);
    expect(await mayReceiveFile(ctxOf(stranger), stranger, teen)).toBe(true);
  });

  it("แอดมิน: มาตรวัดพื้นที่ไฟล์รวมทั้งบัญชี (เทียบโควตาฟรี 5 GB)", async () => {
    const r = await env.DB.prepare("SELECT bytes, files FROM file_storage WHERE id = 1").first<{ bytes: number; files: number }>();
    expect(r!.bytes).toBeGreaterThanOrEqual(0);
    expect(r!.files).toBeGreaterThanOrEqual(0);
  });
});
