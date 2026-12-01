/** โปรโตคอล WebSocket ระหว่าง client กับ ChatRoom */

export interface Message {
  id: string;
  seq: number;
  author_id: string;
  /** null เมื่อถูกลบ (ซ่อน) */
  content: string | null;
  /** R2 keys: att/<kind>/<roomId>/<userId>/<uuid>.<ext> → เปิดผ่าน /api/media/<key> */
  attachments: string[];
  sticker_id: string | null;
  reply_to: string | null;
  edited_at: number | null;
  deleted_at: number | null;
  created_at: number;
}

export type ClientMsg =
  | { t: "ping" }
  | { t: "typing" }
  | { t: "read" }
  | { t: "history"; before?: number | null }
  | { t: "send"; nonce?: string; content?: string | null; attachments?: string[]; sticker_id?: string | null; reply_to?: string | null }
  | { t: "edit"; id: string; content: string }
  | { t: "delete"; id: string };

export type ServerMsg =
  | { t: "hello"; room: string; history: Message[]; online: string[] }
  | { t: "pong" }
  | { t: "history"; messages: Message[] }
  | { t: "message"; message: Message }
  | { t: "update"; message: Message }
  | { t: "typing"; user_id: string }
  | { t: "presence"; online: string[] }
  | { t: "ack"; nonce?: string; id: string }
  | { t: "error"; code: string; nonce?: string };

/** รูปที่แนบได้ (mime → นามสกุล) · ≤ 5 MB */
export const ATTACHMENT_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** ไม่มี R2: เก็บรูปใน SQLite ของห้อง (Durable Object) ชั่วคราว ≤ 1 MB/รูป (client ย่อรูปก่อนส่ง) */
export const MAX_FALLBACK_BYTES = 1024 * 1024;
