/**
 * #esport-ai-media: แนบรูป/PDF/ไฟล์ข้อความให้ผู้ช่วย · วิดีโอคอล (ภาพนิ่ง 1 เฟรม/คำถาม · ผู้เยาว์ไม่ส่งภาพกล้อง · นาที/วัน)
 * · แจ้งก่อนส่งไป Anthropic · ต่อคน/วัน · ใช้ไฟล์ได้ครั้งเดียว · ค่าต่อรูป/หน้า · URL ผ่าน cache (CSAM) · คู่มือ /help เข้าคลังผู้ช่วย
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeCtx } from "../src/server/ctx";
import type { Env } from "../src/server/env";
import * as S from "../src/server/services/support";
import * as M from "../src/server/services/support-media";
import { buildRequest, DEFAULT_PERSONA } from "../src/server/ai/brain";
import { appGuide } from "../src/server/ai/app-guide";
import { exportMyData } from "../src/server/services/privacy";
import { GUIDE_TOPICS } from "../src/guide/topics";
import { birthForAge, mkUser } from "./helpers";

const base = { ...env, AI_MOCK: "1", DEV_EMAIL_ECHO: "1", AI_ADMIN_ENABLED: "1" } as Env;
const c = (id: string, e: Partial<Env> = {}) => makeCtx({ ...base, ...e } as Env, id);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]);
const enc = (s: string) => new TextEncoder().encode(s);
function pdf(pages: number, extra = "") {
  const objs = Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n`).join("");
  return enc(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count ${pages} >>\nendobj\n${objs}${extra}trailer\n<< /Root 1 0 R >>\n%%EOF`);
}
async function deflate(s: string) {
  const out = new Response(new Blob([s]).stream().pipeThrough(new CompressionStream("deflate")));
  return new Uint8Array(await out.arrayBuffer());
}
const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

async function ready(opts: Parameters<typeof mkUser>[0] = {}) {
  const id = await mkUser(opts);
  await S.ackNotice(c(id));
  await M.ackMediaNotice(c(id));
  return id;
}
async function ask(id: string, input: { text?: string; media?: string | null; lang?: string }, e: Partial<Env> = {}) {
  const evs: S.AskEvent[] = [];
  await S.askSupport(c(id, e), { lang: "th", ...input }, (x) => evs.push(x));
  return (evs.find((x) => x.t === "done") as Extract<S.AskEvent, { t: "done" }>).message!;
}

describe("แนบไฟล์: แจ้งก่อน + ตรวจชนิดจริง", () => {
  it("ต้องรับทราบแชท + แจ้งส่งไฟล์ไป Anthropic ก่อน", async () => {
    const id = await mkUser();
    await expect(M.uploadSupportMedia(c(id), "image", "a.png", buf(PNG))).rejects.toThrow("notice_required");
    await S.ackNotice(c(id));
    await expect(M.uploadSupportMedia(c(id), "image", "a.png", buf(PNG))).rejects.toThrow("media_notice_required");
    expect((await M.mediaStatus(c(id))).notice).toBe(false);
    await M.ackMediaNotice(c(id));
    expect((await M.mediaStatus(c(id))).notice).toBe(true);
    const up = await M.uploadSupportMedia(c(id), "image", "a.png", buf(PNG));
    expect(up).toMatchObject({ kind: "image", mime: "image/png", url: `/chat/m/s/${up.id}.png` });
  });

  it("รูป jpg/png/webp · PDF ≤ 10 หน้า · ข้อความ txt/csv/md/json · อื่น = อ่านไม่ได้", async () => {
    const id = await ready();
    expect((await M.uploadSupportMedia(c(id), "image", "x.jpg", buf(JPG))).mime).toBe("image/jpeg");
    await expect(M.uploadSupportMedia(c(id), "image", "x.gif", buf(enc("GIF89a....")))).rejects.toThrow("file_unreadable");
    expect((await M.uploadSupportMedia(c(id), "pdf", "doc.pdf", buf(pdf(3)))).pages).toBe(3);
    await expect(M.uploadSupportMedia(c(id), "pdf", "big.pdf", buf(pdf(11)))).rejects.toThrow("pdf_too_many_pages");
    await expect(M.uploadSupportMedia(c(id), "pdf", "lock.pdf", buf(pdf(1, "/Encrypt 9 0 R\n")))).rejects.toThrow("pdf_encrypted");
    await expect(M.uploadSupportMedia(c(id), "pdf", "fake.pdf", buf(enc("hello")))).rejects.toThrow("file_unreadable");
    expect((await M.uploadSupportMedia(c(id), "text", "list.csv", buf(enc("name,score\nnok,9")))).kind).toBe("text");
    await expect(M.uploadSupportMedia(c(id), "text", "run.exe", buf(enc("MZ")))).rejects.toThrow("file_unreadable");
    await expect(M.uploadSupportMedia(c(id), "text", "bad.json", buf(enc("{nope")))).rejects.toThrow("file_unreadable");
    await expect(M.uploadSupportMedia(c(id), "text", "bin.txt", buf(new Uint8Array([0xff, 0xfe, 0x00])))).rejects.toThrow("file_unreadable");
    await expect(M.uploadSupportMedia(c(id), "text", "big.txt", buf(new Uint8Array(M.TEXT_MAX_BYTES + 1).fill(65)))).rejects.toThrow("file_too_large");
    await expect(M.uploadSupportMedia(c(id), "video", "x.mp4", buf(enc("x")))).rejects.toThrow("file_unreadable");
  });

  it("นับหน้า PDF ในวัตถุที่บีบอัด (object stream · PDF 1.5+)", async () => {
    const inner = Array.from({ length: 12 }, () => "<< /Type /Page /Parent 2 0 R >>").join("\n");
    const z = await deflate(inner);
    const head = enc(`%PDF-1.7\n5 0 obj\n<< /Type /ObjStm /N 12 /First 10 /Filter /FlateDecode /Length ${z.length} >>\nstream\n`);
    const tail = enc("\nendstream\nendobj\n%%EOF");
    const b = new Uint8Array(head.length + z.length + tail.length);
    b.set(head);
    b.set(z, head.length);
    b.set(tail, head.length + z.length);
    expect(await M.pdfPages(b)).toBe(12);
    expect(await M.pdfPages(pdf(4))).toBe(4);
  });

  it("เพดานต่อคน/วัน (รูป · PDF)", async () => {
    const id = await ready();
    const e = { AI_IMAGES_USER_DAILY: "2", AI_PDFS_USER_DAILY: "1" };
    await M.uploadSupportMedia(c(id, e), "image", "1.png", buf(PNG));
    await M.uploadSupportMedia(c(id, e), "image", "2.png", buf(PNG));
    await expect(M.uploadSupportMedia(c(id, e), "image", "3.png", buf(PNG))).rejects.toThrow("image_daily_limit");
    await M.uploadSupportMedia(c(id, e), "pdf", "a.pdf", buf(pdf(1)));
    await expect(M.uploadSupportMedia(c(id, e), "pdf", "b.pdf", buf(pdf(1)))).rejects.toThrow("pdf_daily_limit");
    expect((await M.mediaStatus(c(id, e))).left).toMatchObject({ image: 0, pdf: 0 });
    // ค่าเริ่ม: รูป 10 · PDF 3
    expect(M.mediaConfig(base)).toMatchObject({ imagesDaily: 10, pdfsDaily: 3, callMinutesDaily: 20 });
  });
});

describe("ถามพร้อมไฟล์", () => {
  it("รูป → AI เห็นรูป · ข้อความเก็บแค่แท็กไฟล์ · ใช้ได้ครั้งเดียว · นับค่าต่อรูปในเพดานเดิม", async () => {
    const id = await ready();
    const before = await S.monthSpend(env.DB, Date.now());
    const up = await M.uploadSupportMedia(c(id), "image", "cat.png", buf(PNG));
    const r = await ask(id, { text: "", media: up.id });
    expect(r.content).toContain("ในรูปนี้");
    const d = await S.mySupport(c(id));
    const mine = d.messages.findLast((m) => m.role === "user")!;
    expect(mine.content).toBe("ช่วยดูไฟล์นี้หน่อย");
    expect(mine.attachment).toMatchObject({ id: up.id, kind: "image", url: `/chat/m/s/${up.id}.png` });
    await expect(ask(id, { text: "อีกที", media: up.id })).rejects.toThrow("media_not_found");
    const after = await S.monthSpend(env.DB, Date.now());
    expect(after.images - before.images).toBe(1);
    expect(after.image_micro).toBeGreaterThan(before.image_micro);
  });

  it("ไฟล์ของคนอื่นใช้ไม่ได้", async () => {
    const a = await ready();
    const b = await ready();
    const up = await M.uploadSupportMedia(c(a), "image", "x.png", buf(PNG));
    await expect(ask(b, { text: "ดู", media: up.id })).rejects.toThrow("media_not_found");
  });

  it("PDF/ข้อความ → document block · ค่าต่อหน้า PDF · คำถามถัดไปเห็นแค่ชื่อไฟล์", async () => {
    const id = await ready();
    const p = await M.uploadSupportMedia(c(id), "pdf", "rules.pdf", buf(pdf(2)));
    expect((await ask(id, { text: "สรุปให้หน่อย", media: p.id })).content).toContain("PDF");
    const t = await M.uploadSupportMedia(c(id), "text", "notes.md", buf(enc("# ตารางซ้อม\nจันทร์ 2 ทุ่ม")));
    expect((await ask(id, { text: "อ่านหน่อย", media: t.id })).content).toContain("# ตารางซ้อม");
    const sp = await S.monthSpend(env.DB, Date.now());
    expect(sp.pdf_pages).toBeGreaterThanOrEqual(2);
    expect(sp.text_files).toBeGreaterThanOrEqual(1);
  });

  it("แอดมินเห็นค่าเฉลี่ยจริงต่อรูป/หน้า PDF", async () => {
    const admin = await mkUser({ admin: true });
    const ov = await S.adminSupportOverview(c(admin));
    expect(ov.media.limits.imagesDaily).toBe(10);
    expect(ov.media.perImageUsd).toBeGreaterThan(0);
    expect(ov.media.perPdfPageUsd).toBeGreaterThan(0);
  });

  it("รูปส่งเป็น URL ของโซน (ผ่าน cache + CSAM Scanning Tool) เมื่อเปิด URL สุ่ม · ไม่งั้น base64", () => {
    const row = { id: "1b4e28ba-2fa1-4d3b-8e5f-0a1b2c3d4e5f", user_id: "u", kind: "image" as const, mime: "image/jpeg", name: "a.jpg", bytes: 3, pages: null, used_at: null, created_at: 0 };
    const on = M.contentBlock({ ...base, MEDIA_CAPABILITY_URLS: "1", SITE_URL: "https://arena.aaiixz.com" } as Env, row, JPG);
    expect(on).toEqual({ type: "image", source: { type: "url", url: `https://arena.aaiixz.com/chat/m/s/${row.id}.jpg` } });
    const off = M.contentBlock(base, row, JPG) as { source: { type: string; media_type: string } };
    expect(off.source).toMatchObject({ type: "base64", media_type: "image/jpeg" });
    const pdfB = M.contentBlock(base, { ...row, kind: "pdf", mime: "application/pdf" }, pdf(1)) as { type: string; source: { media_type: string } };
    expect(pdfB).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
  });

  it("buildRequest: ไฟล์อยู่หน้าข้อความผู้ใช้ · คู่มือแอปอยู่ใน system ที่ cache", () => {
    const { body } = buildRequest({ persona: DEFAULT_PERSONA, lang: "th", history: [], kb: [], question: "นี่อะไร", userHash: "h", guide: "<app_guide>x</app_guide>", attachment: { block: { type: "image", source: { type: "url", url: "https://x/y.jpg" } }, tokens: 1600 } });
    const last = body.messages.findLast((m) => m.role === "user")!.content as { type: string }[];
    expect(last.map((b) => b.type)).toEqual(["image", "text"]);
    expect(body.system[0].text).toContain("<app_guide>x</app_guide>");
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
  });
});

describe("รูปผ่าน URL สุ่ม", () => {
  it("รูปดึงได้ด้วย token · PDF/ข้อความไม่ผ่านทางนี้ · token ผิดรูปแบบ = ไม่มี", async () => {
    const id = await ready();
    const img = await M.uploadSupportMedia(c(id), "image", "a.png", buf(PNG));
    expect((await M.mediaByToken(env.DB, `${img.id}.png`))!.mime).toBe("image/png");
    expect(await M.mediaByToken(env.DB, `${img.id}.jpg`)).toBeNull();
    const p = await M.uploadSupportMedia(c(id), "pdf", "a.pdf", buf(pdf(1)));
    expect(await M.mediaByToken(env.DB, `${p.id}.png`)).toBeNull();
    expect(await M.mediaByToken(env.DB, "../etc.png")).toBeNull();
  });
});

describe("วิดีโอคอลกับผู้ช่วย", () => {
  it("ภาพกล้อง 1 เฟรม → AI ดูได้ → ลบภาพทันทีหลังตอบ (ไม่บันทึก) · ไม่แสดงซ้ำในแชท", async () => {
    const id = await ready();
    const f = await M.uploadSupportMedia(c(id), "frame", "camera.jpg", buf(JPG));
    expect((await ask(id, { text: "นี่คืออะไร", media: f.id })).content).toContain("ในรูปนี้");
    expect(await M.mediaByToken(env.DB, `${f.id}.jpg`)).toBeNull();
    const mine = (await S.mySupport(c(id))).messages.findLast((m) => m.role === "user")!;
    expect(mine.attachment).toMatchObject({ kind: "frame", url: null });
  });

  it("ผู้เยาว์: คอลได้ แต่ส่งภาพกล้องให้ AI ไม่ได้", async () => {
    const id = await ready({ birth: birthForAge(15), zone: "la" });
    const st = await M.callStart(c(id));
    expect(st.cameraToAi).toBe(false);
    expect(st.framesLeft).toBe(0);
    await expect(M.uploadSupportMedia(c(id), "frame", "camera.jpg", buf(JPG))).rejects.toThrow("minor_camera_off");
    // รูปที่เลือกเองยังส่งได้ (สแกน CSAM แบบรูปแนบเดิม)
    expect((await M.uploadSupportMedia(c(id), "image", "hw.jpg", buf(JPG))).kind).toBe("image");
  });

  it("นับนาทีต่อคน/วัน · ครบแล้วจบสาย · เริ่มใหม่ไม่ได้ · tick ละไม่เกิน 30 วิ", async () => {
    const id = await ready();
    const e = { AI_CALL_MINUTES_DAILY: "1" };
    expect((await M.callStart(c(id, e))).secondsLeft).toBe(60);
    expect(await M.callTick(c(id, e), 500)).toEqual({ secondsLeft: 30, ended: false });
    expect(await M.callTick(c(id, e), 30)).toEqual({ secondsLeft: 0, ended: true });
    await expect(M.callStart(c(id, e))).rejects.toThrow("call_daily_limit");
  });
});

describe("คู่มือ /help เข้าคลังผู้ช่วย", () => {
  it("ทุกภาษามีทุกหัวข้อ + ลิงก์ /help#… · ปุ่มเป็นชื่อจริง (ไม่มี {token})", async () => {
    for (const l of ["th", "en", "zh-Hans", "ko", "lo"]) {
      const g = await appGuide(l);
      for (const t of GUIDE_TOPICS) expect(g, `${l} ${t.id}`).toContain(`/help#${t.id}`);
      expect(g).not.toMatch(/\{[a-z0-9-]+\}/);
    }
    expect(await appGuide("th")).toContain("ไมค์ (คุยด้วยเสียง)");
  });
  it("ถาม \"รูปไมค์ข้างๆใช้ทำอะไร\" → ตอบจากคู่มือ ไม่ส่งต่อแอดมิน", async () => {
    const id = await ready();
    const r = await ask(id, { text: "รูปไมค์ข้างๆใช้ทำอะไร" });
    expect(r.content).toContain("ไมค์");
    expect(r.content).toContain("/help#assistant");
    expect(r.source).toBe("llm");
  });
});

describe("PDPA", () => {
  it("ดาวน์โหลดข้อมูลมีรายการไฟล์ (ไม่มีเนื้อไฟล์) · cron ลบไฟล์เกินระยะเก็บ", async () => {
    const id = await ready();
    const up = await M.uploadSupportMedia(c(id), "image", "x.png", buf(PNG));
    const d = (await exportMyData(c(id))) as unknown as { ai_assistant_files: { id: string; name: string; data?: unknown }[] };
    expect(d.ai_assistant_files.find((f) => f.id === up.id)).toMatchObject({ name: "x.png" });
    expect(d.ai_assistant_files[0].data).toBeUndefined();
    await env.DB.prepare("UPDATE ai_media SET created_at = ? WHERE id = ?").bind(Date.now() - 200 * 86_400_000, up.id).run();
    await S.cleanupSupport(c(id));
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_media_chunks WHERE media_id = ?").bind(up.id).first("n")).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_media WHERE id = ?").bind(up.id).first("n")).toBe(0);
  });
});
