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

/** ข้อความที่คนพิมพ์ → ตัวอย่างสำหรับรายการแชท (พิมพ์ 📞 เองต้องไม่กลายเป็น "สายที่ไม่ได้รับ") · คิว push ใช้ตัวนี้ด้วย (#notify-look: ข้อความที่คนพิมพ์เองต้องไม่ถูกแปลงเป็นคำ) */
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

/** #notify-look (issue #281): ชนิดใน data ของแจ้งเตือน — ชื่อตรงกับฝั่งแอป · คอนแทคไม่มีชนิดของตัวเอง = text */
export type PushType = "voice" | "photo" | "file" | "sticker" | "location" | "call" | "text";
export type PushWords = Record<"pVoice" | "pPhoto" | "pPhotos" | "pFile" | "pSticker" | "pLocation" | "pContact" | "pCall" | "pVideo" | "liveShare" | "liveArrived", string>;
const PUSH_TYPE: Record<ChatPreview["kind"], PushType> = { text: "text", contact: "text", missed: "call", missedVideo: "call", voice: "voice", photo: "photo", file: "file", location: "location", sticker: "sticker", live: "location", arrived: "location" };
export const pushType = (p: ChatPreview): PushType => PUSH_TYPE[p.kind];

/** คำในแจ้งเตือนตามภาษาผู้รับ (แทนอิโมจีลอย ๆ) */
export function pushLabel(p: ChatPreview, L: PushWords, name = ""): string {
  switch (p.kind) {
    case "text":
      return p.text;
    case "voice":
      return L.pVoice.replace("{t}", p.detail ?? "");
    case "photo":
      return p.detail ? L.pPhotos.replace("{n}", p.detail) : L.pPhoto;
    case "file":
      return L.pFile.replace("{name}", () => p.detail ?? "");
    case "sticker":
      return L.pSticker;
    case "location":
      return L.pLocation;
    case "contact":
      return L.pContact;
    case "missed":
      return L.pCall;
    case "missedVideo":
      return L.pVideo;
    // #live-location: บอกแค่ว่าแชร์/ถึงแล้ว ไม่มีพิกัดหรือชื่อสถานที่
    case "live":
      return L.liveShare.replace("{name}", () => name);
    case "arrived":
      return L.liveArrived.replace("{name}", () => name);
  }
}

/** #tap-callback (issue #274): แถวนี้โทรกลับได้ไหม — DM 1:1 ที่อีกฝ่ายโทรมาแล้วเราไม่ได้รับเท่านั้น (อิโมจิที่คนพิมพ์เองไม่นับ) */
export function missedFrom(c: { kind: string; preview: string | null; preview_mine: boolean }): "voice" | "video" | null {
  if (c.kind !== "dm" || c.preview_mine || c.preview === null) return null;
  const k = parsePreview(c.preview).kind;
  return k === "missed" ? "voice" : k === "missedVideo" ? "video" : null;
}
