/** ตัวอย่างต้นฉบับของการตอบกลับ (#msg-reply · issue #207 PR 1) — server สร้างส่งมากับข้อความ · แถบเหนือช่องพิมพ์ใช้ตัวเดียวกัน */
import type { Message, ReplyPreview } from "@/realtime/protocol";

export const REPLY_TEXT_MAX = 160;

export function replyPreview(m: Message): ReplyPreview {
  const base = { id: m.id, seq: m.seq, author_id: m.author_id };
  if (m.deleted_at) return { ...base, kind: "text", deleted: true };
  const text = m.content && !m.contact ? { text: [...m.content.replace(/\s+/g, " ").trim()].slice(0, REPLY_TEXT_MAX).join("") } : {};
  if (m.contact) return { ...base, kind: "contact" };
  if (m.location || m.live) return { ...base, kind: "location" };
  if (m.sticker_id) return { ...base, kind: "sticker", sticker_id: m.sticker_id, ...text };
  const key = m.attachments.find((k) => !k.startsWith("file/"));
  if (key) return { ...base, kind: "photo", key, ...text };
  const f = m.files?.[0];
  if (f?.voice) return { ...base, kind: "voice", dur: f.voice.dur, ...text };
  if (f) return { ...base, kind: "file", text: f.name.slice(0, REPLY_TEXT_MAX) };
  return { ...base, kind: "text", ...text };
}

/**
 * ข้อความที่โชว์ในตัวอย่างตามกติกาผู้เยาว์/คนแปลกหน้า (เดียวกับข้อความเต็ม): guard = ซ่อนลิงก์ + เบลอรูป · hideFile = ไม่บอกชื่อไฟล์
 */
export function quoteText(p: ReplyPreview, r: { guard: boolean; hideFile: boolean }, linkHidden: string): string | null {
  if (p.deleted || !p.text || (p.kind === "file" && r.hideFile)) return null;
  return r.guard ? p.text.replace(/https?:\/\/[^\s<>"']+/gi, () => linkHidden) : p.text;
}
