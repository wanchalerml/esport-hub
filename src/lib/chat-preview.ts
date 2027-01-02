/**
 * #chat-list-icons (issue #271): ตัวอย่างข้อความล่าสุดในรายการแชท — ที่เดียวที่รู้รูปแบบ
 * ค่าใน D1/ห้องเป็นข้อความสั้นเหมือนเดิม (ของเก่าใช้ได้ทันที · push ใช้ข้อความเดิม) → หน้าเว็บแยกชนิดจากรูปแบบที่ chat-room.ts เขียนเท่านั้น
 */
export type PreviewKind = "voice" | "missed" | "missedVideo" | "photo" | "file" | "location" | "contact" | "sticker" | "live" | "arrived";
export type ChatPreview = { kind: "text"; text: string } | { kind: PreviewKind; /** เวลาเสียง · จำนวนรูป · ชื่อไฟล์ */ detail?: string };

/** ตัวเชื่อมคำที่มองไม่เห็น: นำหน้าข้อความที่คนพิมพ์เองแต่หน้าตาเหมือนของระบบ */
const TYPED = "\u2060";

const SYSTEM: [PreviewKind, RegExp][] = [
  ["voice", /^🎤 (\d+:\d\d)$/u],
  ["missed", /^📞$/u],
  ["missedVideo", /^📹$/u],
  ["photo", /^📷(?: (\d+))?$/u],
  ["file", /^📎 (.+)$/u],
  ["location", /^📍$/u],
  ["contact", /^👤 .+$/u],
  ["sticker", /^🙂$/u],
  // #live-location
  ["live", /^📡$/u],
  ["arrived", /^🏁$/u],
];

export function parsePreview(s: string): ChatPreview {
  for (const [kind, re] of SYSTEM) {
    const m = s.match(re);
    if (m) return m[1] ? { kind, detail: m[1] } : { kind };
  }
  return { kind: "text", text: s.startsWith(TYPED) ? s.slice(TYPED.length) : s };
}

/** ข้อความที่คนพิมพ์ → ตัวอย่างสำหรับรายการแชท (พิมพ์ 📞 เองต้องไม่กลายเป็น "สายที่ไม่ได้รับ") · ห้ามใช้กับข้อความที่ส่งเข้า push */
export const typedPreview = (s: string): string => (parsePreview(s).kind === "text" ? s : TYPED + s);

export type PreviewWords = Record<"missedCall" | "missedVideoCall" | "noAnswer", string> & { msgReply: Record<"voice" | "photo" | "location" | "contact" | "sticker" | "live" | "arrived", string> };

/** คำที่เห็นในแถว (ใช้ค้นหาด้วย) · mine = ฉันเป็นคนส่ง/คนโทร */
export function previewLabel(p: ChatPreview, u: PreviewWords, mine: boolean): string {
  switch (p.kind) {
    case "text":
      return p.text;
    case "voice":
      return `${u.msgReply.voice} ${p.detail}`;
    case "missed":
      return mine ? u.noAnswer : u.missedCall;
    case "missedVideo":
      return mine ? u.noAnswer : u.missedVideoCall;
    case "photo":
      return p.detail ? `${u.msgReply.photo} ×${p.detail}` : u.msgReply.photo;
    case "file":
      return p.detail ?? "";
    default:
      return u.msgReply[p.kind];
  }
}

/** #tap-callback (issue #274): แถวนี้โทรกลับได้ไหม — DM 1:1 ที่อีกฝ่ายโทรมาแล้วเราไม่ได้รับเท่านั้น (อิโมจิที่คนพิมพ์เองไม่นับ) */
export function missedFrom(c: { kind: string; preview: string | null; preview_mine: boolean }): "voice" | "video" | null {
  if (c.kind !== "dm" || c.preview_mine || c.preview === null) return null;
  const k = parsePreview(c.preview).kind;
  return k === "missed" ? "voice" : k === "missedVideo" ? "video" : null;
}
