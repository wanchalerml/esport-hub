/** โปรโตคอล WebSocket ระหว่าง client กับ ChatRoom */

export interface FileMeta {
  key: string;
  name: string;
  ext: string;
  size: number;
  expires_at: number;
  /** หมดอายุ/ถูกลบแล้ว = การ์ดบอกว่าหมดอายุ */
  gone: boolean;
  /** ข้อความเสียง (#esport-voice-msg): ความยาว ms + คลื่นเสียง (48 ค่า 0–255 · base64url) */
  voice?: { dur: number; wave: string };
}

export interface Message {
  id: string;
  seq: number;
  author_id: string;
  /** null เมื่อถูกลบ (ซ่อน) */
  content: string | null;
  /** R2 keys: att/<kind>/<roomId>/<userId>/<uuid>.<ext> → เปิดผ่าน /api/media/<key> */
  attachments: string[];
  /** ไฟล์ทั่วไป (#esport-files) — ข้อมูลการ์ด (key อยู่ใน attachments ด้วย) */
  files?: FileMeta[];
  sticker_id: string | null;
  reply_to: string | null;
  /** #msg-reply: ตัวอย่างต้นฉบับ (server สร้างจากแถวปัจจุบันทุกครั้ง) · หน้าเก่าไม่รู้จัก = แสดงเหมือนข้อความปกติ */
  reply?: ReplyPreview;
  /** #msg-react: ยอดรวม "ในสายตาของผู้ดูคนนี้" (คนที่บล็อกกันไม่นับ) · ไม่มีช่องนี้ใน t:"message"/"update" → คงค่าเดิม */
  reactions?: Reactions;
  edited_at: number | null;
  deleted_at: number | null;
  created_at: number;
  /** การ์ดสายที่ไม่ได้รับ (#esport-call-offline) · ผู้เขียน = คนโทร */
  call?: CallCard;
  /**
   * #call-history: การ์ดสายที่รับแล้วคุยจบ (ผู้เขียน = คนโทร/คนเริ่มสายกลุ่ม) · ช่องแยกจาก call
   * เพราะหน้าเก่าแสดง call ทุกแบบเป็น "สายที่ไม่ได้รับ" · ส่งเฉพาะหน้าที่บอกรุ่น (cl=1)
   */
  callLog?: CallLog;
  /** #chat-video-p2p: บรรทัดบันทึกการส่งวิดีโอจากเครื่องถึงเครื่อง (ผู้เขียน = คนส่ง) · ไม่มีชื่อไฟล์/ภาพ/ขนาด */
  vid?: { ok: boolean };
  /** #msg-forward: ข้อความที่ส่งต่อมา (ไม่มีข้อมูลว่าใครส่งเดิม/มาจากห้องไหน) · หน้าเก่าไม่รู้จักช่องนี้ = แสดงเหมือนข้อความปกติ */
  forwarded?: true;
  /** #contact-card: คอนแทค = โปรไฟล์ใน AaiixZ (ชื่อ/รูปดึงสดผ่าน /api/rooms/:room/messages/:id/contact) · null เมื่อถูกลบ ·
   *  content = ข้อความสำรอง ("👤 …") ให้หน้าเก่า/รายการแชท/push */
  contact?: { id: string } | null;
  /** แชร์ตำแหน่งครั้งเดียว (#chat-composer-plus) · ไม่ติดตามสด · null เมื่อถูกลบ */
  location?: GeoPoint | null;
  /** #live-location: การ์ดแชร์ตำแหน่งสด / ข้อความ "ถึงแล้ว" · ไม่มีพิกัดที่นี่เสมอ (พิกัดมาทาง t:"live" ตอนยังแชร์อยู่เท่านั้น) · null เมื่อถูกลบ */
  live?: LiveCard | LiveArrived | null;
}

/** end = เวลาที่จบ (ไม่มี = เซิร์ฟเวอร์ยังไม่ปิด) */
export interface LiveCard {
  until: number;
  end?: number;
}
export interface LiveArrived {
  arrive: true;
}
/** จุดล่าสุดของการแชร์สด 1 ชุด · age/left = ms นับจากเวลาเซิร์ฟเวอร์ (ไม่ต้องเชื่อนาฬิกาเครื่อง) · dest เฉพาะเมื่อคนแชร์เปิดให้เห็น */
export interface LivePoint {
  id: string;
  p: GeoPoint;
  age: number;
  left: number;
  dest?: { lat: number; lng: number };
}
/** เลือกได้เท่านี้ (นาที) ไม่มีแบบไม่จำกัด */
export const LIVE_MINUTES = [15, 60, 480] as const;
/** ความถี่ที่เครื่องคนแชร์ส่ง: ขยับเกิน 20 ม. ไม่ถี่กว่า 15 วิ · อยู่กับที่ทุก 60 วิ */
export const LIVE_MOVE_M = 20;
export const LIVE_MOVE_MS = 15_000;
export const LIVE_IDLE_MS = 60_000;
/** เซิร์ฟเวอร์ทิ้งจุดที่ถี่กว่านี้ (หลายแท็บ/หน้าเว็บที่ถูกแก้) */
export const LIVE_MIN_MS = 10_000;
/** เงียบเกินนี้ = ไม่แสดงว่ายังสด */
export const LIVE_STALE_MS = 120_000;
/** ถึงแล้ว: รัศมี + ความแม่นแย่สุดที่นับ */
export const ARRIVE_M = 100;
export const ARRIVE_ACC_M = 100;

/** #msg-reply: deleted = ต้นฉบับถูกลบ (ไม่ส่งเนื้อหา) · seq ไว้โหลดประวัติไปหาต้นฉบับ (ไม่มี = ต้นฉบับไม่อยู่แล้ว) */
export interface ReplyPreview {
  id: string;
  seq?: number;
  author_id?: string;
  kind: "text" | "photo" | "voice" | "file" | "sticker" | "location" | "contact";
  text?: string;
  /** รูปแรก (เปิดผ่านสิทธิ์รูปเดิม) */
  key?: string;
  sticker_id?: string;
  dur?: number;
  deleted?: true;
}

/** #msg-react: n = คนกดทั้งหมด · top = อีโมจิที่มากสุด ≤ 3 · me = ของฉัน */
export interface Reactions {
  n: number;
  top: string[];
  me?: string;
}

/** พิกัด 5 ตำแหน่ง (≈ 1 m) + ความแม่น ±m · เก็บในข้อความเท่านั้น (ไม่มีที่อื่น) */
export interface GeoPoint {
  lat: number;
  lng: number;
  acc: number;
}

export interface CallCard {
  /** no_answer = ไม่มีคนรับ/คนโทรวางก่อน · declined = ปฏิเสธ */
  status: "no_answer" | "declined";
  video: boolean;
}

/** #call-history: dur = วินาทีที่คุย (server คิดจากเวลารับสายถึงเวลาจบ/เริ่มหลุด) · group = สายกลุ่ม */
export interface CallLog {
  video: boolean;
  dur: number;
  group?: boolean;
}

export type ClientMsg =
  | { t: "ping" }
  /** หน้าซ่อน/แสดง (#arena-call-push): ซ่อน = ไม่นับว่าเปิดห้องอยู่ → สาย/ข้อความไป push */
  | { t: "vis"; hidden: boolean }
  /** #typing-status: kind "voice" = กำลังอัดเสียง */
  | { t: "typing"; kind?: "voice" }
  | { t: "read" }
  /** to (#msg-reply): seq ต้นฉบับที่กำลังหา → server ส่งช่วงใหญ่ขึ้น (≤ 200) · server เก่าไม่รู้จัก = หน้าละ 50 ตามเดิม */
  | { t: "history"; before?: number | null; to?: number | null }
  /** #chat-search: ช่วงรอบ seq (around) · ถัดจากที่มี (after) · ไม่ใส่ทั้งคู่ = กลับมาล่าสุด */
  | { t: "window"; around?: number; after?: number }
  /** #msg-react: emoji = null → เอาออก */
  | { t: "react"; id: string; emoji: string | null }
  /** #msg-pin-star: ปัก/เลิกปักในห้อง (ทุกคนเห็น) */
  | { t: "pin"; id: string; on: boolean }
  | { t: "send"; nonce?: string; content?: string | null; attachments?: string[]; sticker_id?: string | null; reply_to?: string | null; location?: GeoPoint | null }
  | { t: "edit"; id: string; content: string }
  | { t: "delete"; id: string }
  /** #live-location: จุดใหม่ของการแชร์ที่ฉันเริ่มไว้ (id = ข้อความการ์ด) */
  | { t: "live"; id: string; p: GeoPoint }
  // ───── โทร 1:1 (DM) — signaling ผ่าน WebSocket เดิม ─────
  | { t: "call"; action: "invite"; callId: string; video: boolean }
  | { t: "call"; action: "accept" | "decline" | "hangup"; callId: string; reason?: "no_answer" }
  /** #call-answer-silent: คนรับกดรับแล้ว กำลังเปิดไมค์/เตรียมต่อ (accept ตามมาเมื่อพร้อม) · หน้าเก่าไม่ส่ง = เหมือนเดิม */
  | { t: "call"; action: "answering"; callId: string }
  | { t: "call"; action: "signal"; callId: string; data: CallSignal }
  /** #call-record: ขอ/ตอบ/หยุดบันทึกเสียงสาย 1:1 (ไม่มีเสียงผ่านเซิร์ฟเวอร์) — DO ตัดสินและส่งต่อ */
  | { t: "call"; action: "rec"; callId: string; op: RecOp }
  /** #chat-video-p2p: คนรับ accept/decline/done · ทั้งสองฝั่ง cancel/fail/signal/stat — DO ตรวจสิทธิ์และส่งต่อ (ไม่มีไฟล์ผ่านที่นี่) */
  | { t: "vid"; id: string; op: "accept" | "decline" | "cancel" | "done" }
  | { t: "vid"; id: string; op: "fail"; why?: VidWhy }
  | { t: "vid"; id: string; op: "signal"; data: CallSignal }
  /** relay = เส้นทางผ่าน TURN · bytes = ไบต์ที่ผ่านแล้ว (นับเข้ามิเตอร์ turn_est) */
  | { t: "vid"; id: string; op: "stat"; relay: boolean; bytes: number }
  // ───── รายงานไบต์ที่วัดจาก getStats (มิเตอร์ข้อมูล) ─────
  | { t: "media_stats"; kind: "sfu" | "turn" | "p2p"; bytes: number }
  /** #call-mb-health: ตัวเลขท้ายสาย (ไบต์รวมส่ง+รับ · โหมด · ชนิดเน็ต · เส้นทาง) — DO ตรวจว่าเป็นคู่สายที่เพิ่งจบ */
  | { t: "call_mb"; callId: string; bytes: number; mode: "normal" | "saver" | "saver3g"; net: "cellular" | "wifi" | null; route: "p2p" | "turn"; video: boolean };

/** ask = ขอ · seen = หน้าของอีกฝั่งขึ้นแผ่นถามแล้ว (หน้าเก่าไม่ส่ง) · allow/deny = คำตอบ · stop = หยุด/ยกเลิกคำขอ (ฝั่งไหนก็ได้) */
export type RecOp = "ask" | "seen" | "allow" | "deny" | "stop";
/** ask/seen = ส่งต่อ · deny = อีกฝั่งไม่อนุญาต · no = สายนี้บันทึกไม่ได้ (ไม่บอกเหตุ) · on = เริ่มได้ (ทั้งสองฝั่ง) · off = ไม่ได้บันทึก (ทั้งสองฝั่ง) */
export type RecState = "ask" | "seen" | "deny" | "no" | "on" | "off";
/** ไม่ตอบภายในเท่านี้ = ไม่อนุญาต */
export const REC_ASK_MS = 20_000;
/** ขอได้กี่ครั้งต่อสาย (กันกดขอรัว) */
export const REC_ASKS_MAX = 3;

/** #chat-video-p2p: เหตุที่ส่งไม่สำเร็จ (ไม่บอกอายุ/สถานะของอีกฝั่ง) */
export type VidWhy = "declined" | "cancelled" | "timeout" | "away" | "call" | "link" | "bad_file" | "lost";
/** ค่าที่ปรับได้ของการส่งวิดีโอจากเครื่องถึงเครื่อง — ที่เดียว */
export const VID = {
  MAX_BYTES: 100 * 1024 * 1024,
  /** ต่อคนส่งต่อวัน (UTC) นับตอนเสนอส่ง */
  PER_DAY: 20,
  /** คนรับไม่กดรับภายในเท่านี้ = หมดเวลา */
  OFFER_MS: 60_000,
  /** ส่งนานสุด */
  MAX_MS: 30 * 60_000,
  /** หลุดจากห้องเกินนี้ = ไม่สำเร็จ */
  AWAY_MS: 30_000,
  /** ใช้ถึงกี่ % ของเพดานรายวัน = ปิดการส่งผ่าน TURN (สายโทรยังใช้ได้) */
  TURN_PCT: 80,
  TYPES: ["video/mp4", "video/quicktime", "video/webm"] as readonly string[],
} as const;

export interface CallSignal {
  sdp?: { type: "offer" | "answer"; sdp: string };
  candidate?: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } | null;
  /** อีกฝั่งดูภาพอยู่ไหม (#esport-call-quality): off = พับจอ/หน้าต่างเล็ก → ลดภาพที่ส่ง */
  view?: "on" | "off";
  /** #ios-call-sound: ผู้ส่งใช้ iPhone แล้วสลับแอป/จอดับ (iOS ตัดไมค์) — ปลายทางบอกว่าเพื่อนอาจไม่ได้ยินชั่วคราว */
  bg?: "on" | "off";
  /** ผู้ส่งปิด/เปิดกล้อง (#esport-video-pip-bug · #esport-call-cam-share) — ปลายทางโชว์รูป/ชื่อแทนกรอบดำ (track.enabled=false ส่งภาพดำ ไม่มี event mute) */
  cam?: "on" | "off";
}

export interface VoiceTrack {
  trackName: string;
  kind: "audio" | "video" | "screen";
}
export interface VoiceParticipant {
  user_id: string;
  session_id: string;
  joined_at: number;
  tracks: VoiceTrack[];
  /** #call-bg-keep: socket หลุด รอต่อกลับ ≤ 30 วิ (ยังอยู่ในห้องเสียง) */
  away?: boolean;
}
export interface VoiceState {
  participants: VoiceParticipant[];
  videoTiles: number;
  maxVideoTiles: number;
}

/** #chat-search: ผลค้นหา 1 ข้อความ · text = ช่วงที่ตรงคำ · file = ชื่อไฟล์ที่ตรงคำ */
export interface SearchHit {
  id: string;
  seq: number;
  author_id: string;
  created_at: number;
  text?: string;
  file?: string;
}
/** next = ค้นข้อความเก่ากว่านี้ต่อได้ (null = หมดห้องแล้ว) */
/** #room-media: รูป/ไฟล์/ลิงก์ในห้อง — 1 รายการต่อ 1 ข้อความ ใหม่ก่อน */
export type MediaKind = "photo" | "file" | "link";
export interface MediaItem {
  id: string;
  seq: number;
  author_id: string;
  created_at: number;
  /** kind = photo */
  photos?: string[];
  /** kind = file · ไม่มีช่องนี้ = ซ่อนจากผู้เยาว์ (คนแปลกหน้า) */
  files?: FileMeta[];
  /** kind = link · ไม่มีช่องนี้ = ซ่อนจากผู้เยาว์ (คนแปลกหน้า) */
  links?: string[];
  /** ผู้เยาว์ + คนแปลกหน้า: เบลอรูป */
  guard?: boolean;
}
export interface MediaPage {
  items: MediaItem[];
  /** ขอหน้าถัดไปด้วย before = next · null = หมดแล้ว */
  next: number | null;
}

export interface SearchPage {
  hits: SearchHit[];
  next: number | null;
}

export type ServerMsg =
  /** pins (#msg-pin-star): ไม่มีช่องนี้ = ไม่มีหมุด */
  | { t: "hello"; room: string; history: Message[]; online: string[]; pins?: ReplyPreview[]; live?: LivePoint[] }
  /** #live-location: จุดล่าสุด · จบแล้วมาเป็น t:"update" (live.end) */
  | { t: "live"; live: LivePoint }
  | { t: "pins"; pins: ReplyPreview[] }
  /** ข้อความที่ฉันติดดาวในห้องนี้ (ส่งให้เจ้าของคนเดียว) */
  | { t: "stars"; ids: string[] }
  | { t: "pong" }
  | { t: "history"; messages: Message[] }
  /** #chat-search: append = ต่อท้ายที่มี · latest = ถึงข้อความล่าสุดแล้ว */
  | { t: "window"; messages: Message[]; append: boolean; latest: boolean }
  | { t: "message"; message: Message }
  | { t: "update"; message: Message }
  /** #msg-reply: ต้นฉบับถูกแก้/ลบ → ตัวอย่างในทุกข้อความที่ตอบกลับมัน */
  | { t: "reply_src"; reply: ReplyPreview }
  /** #stt-spoken-lang: เจ้าของเสียงถอดใหม่เป็นภาษาอื่น → ใครเปิดคำถอดอยู่ให้โหลดใหม่ (ตรวจสิทธิ์ตามเดิม) */
  | { t: "transcript"; key: string }
  | { t: "react"; id: string; reactions: Reactions }
  | { t: "typing"; user_id: string; kind?: "voice" }
  | { t: "read"; user_id: string; at: number }
  | { t: "delivered"; user_id: string; at: number }
  | { t: "presence"; online: string[] }
  | { t: "ack"; nonce?: string; id: string }
  | { t: "error"; code: string; nonce?: string }
  | { t: "call"; action: "invite"; callId: string; from: string; video: boolean }
  | { t: "call"; action: "accept" | "decline" | "hangup"; callId: string; from: string }
  // #call-answer-silent: answering = คนรับกดรับแล้ว (ถึงคนโทร) · accepted = server รับ accept แล้ว (ตอบคนรับ)
  | { t: "call"; action: "answering"; callId: string; from: string }
  | { t: "call"; action: "accepted"; callId: string }
  | { t: "call"; action: "signal"; callId: string; from: string; data: CallSignal }
  | { t: "call"; action: "end"; callId: string; reason: string }
  /** #call-record: by = คนอัด (เฉพาะ on) */
  | { t: "call"; action: "rec"; callId: string; op: RecState; by?: string }
  /** #chat-video-p2p: offer/age ถึงคนรับ · go = เริ่มต่อได้ (by = แท็บที่กดรับ เฉพาะฝั่งรับ) · end = จบ (ok = ถึงครบ) */
  | { t: "vid"; id: string; op: "offer"; from: string; size: number; type: string; left: number }
  | { t: "vid"; id: string; op: "age"; from: string }
  | { t: "vid"; id: string; op: "go"; mine?: boolean }
  | { t: "vid"; id: string; op: "signal"; data: CallSignal }
  | { t: "vid"; id: string; op: "end"; ok: boolean; why?: VidWhy }
  // #call-bg-keep: คู่สาย socket หลุด (away) รอต่อกลับ ≤ 30 วิ · ต่อกลับแล้ว (back)
  | { t: "call"; action: "away" | "back"; callId: string; from: string }
  // สายที่มีผู้เยาว์: relay เท่านั้น · video=false = ถึงเพดานข้อมูลวันนี้ เหลือเสียง (#esport-teen-relay)
  | { t: "call"; action: "limits"; callId: string; relay: boolean; video: boolean }
  // คู่สายไม่ได้เปิดห้องนี้: here=false · push=true ส่งแจ้งเตือนสายเข้าแล้ว (#esport-call-offline)
  | { t: "call"; action: "ringing"; callId: string; here: boolean; push: boolean }
  | { t: "voice"; state: VoiceState };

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

/** #call-answer-silent: กดรับแล้วต้องพร้อมภายในเท่านี้ (เปิดไมค์ + ขอเส้นทาง + เน็ตกลับ) · เกิน = จบสายพร้อมบอกเหตุ · คนโทรรอนานกว่า 5 วิ server 10 วิ */
export const ANSWER_MS = 30_000;
