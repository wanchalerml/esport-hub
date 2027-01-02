/**
 * ChatRoom — Durable Object 1 ตัวต่อห้อง (room = 'channel:<id>' | 'dm:<id>')
 * - SQLite ของ DO เก็บข้อความถาวร (ดูเหตุผลใน docs/handover-esport.md)
 * - WebSocket Hibernation: ห้องเงียบไม่กิน duration · state ต่อ socket อยู่ใน serializeAttachment
 * - presence / typing / ยังไม่อ่าน (เขียน read_states + last_message_at ลง D1 แบบหน่วงรวบ)
 * - ทุกการส่ง/แก้/ลบ ตรวจสิทธิ์ซ้ำกับ D1 ผ่าน authz.roomAccess (สมาชิก/บล็อก/สถานะบัญชี) — ไม่เชื่อ client
 */
import { DurableObject } from "cloudflare:workers";
import { areFriends, blockedMap, canDm, isActive, roomAccess } from "@/server/authz";
import { ANSWER_MS, LIVE_MIN_MS, LIVE_MINUTES, REC_ASK_MS, REC_ASKS_MAX, VID, type LivePoint, type RecOp, type RecState, type VidWhy } from "./protocol";
import type { FileMeta } from "./protocol";
import { MAX_VIDEO_TILES } from "@/server/calls/config";
import { addMediaBytes, isVideoCapped } from "@/server/calls/meter";
import { callNeedsRelay, isMinorForCalls, isRelayCandidate, relayAvailable, sanitizeRelaySdp } from "@/server/calls/relay";
import { utcDay } from "@/server/usage";
import { callKey, mbRow, parseMbReport, thaiDay, thaiMidnight } from "@/server/calls/mb-stats";
import type { Env } from "@/server/env";
import { isPublishedSticker } from "@/server/services/stickers";
import { parsePreview, pushLabel, typedPreview } from "@/lib/chat-preview";
import { deliver, fcmAccount, messageRecipients, reactionNotifiers, PUSH_BUDGET, pushKeys, pushOn, stickerPush, messagePush, type PushStats, type PushText } from "@/server/services/push";
import { recordCallPush, resultFromStats, settleCallPush } from "@/server/services/call-push-log";
import { STT_REDO_MAX, STT_SHARE, STT_USER_SECONDS, runWhisper, sttTurboNeurons } from "@/server/translate/stt";
import { isHintEcho, joinHints, REFINE_RESERVE, refineTranscript, ROOM_WORDS } from "@/server/translate/refine";
import type { AiRun } from "@/server/translate/llm";
import { vocabFor } from "@/server/services/stt-pairs";
import { spokenLang } from "@/server/services/speech-lang";
import { AUTO_STOP_RATIO, MAX_CHARS, USER_DAILY_LIMIT, aiUsageToday, detectLang, engineOf, LLM_STOP_RATIO, protect, restore, TranslateRejected, translateText, UI_TO_LANG } from "@/server/translate/core";
import { hasPushDevice } from "@/server/services/presence";
import { receiptsOn } from "@/server/services/chats";
import { avatarSql } from "@/server/services/avatar-url";
import { timeDb } from "@/server/timing";
import { retentionDays } from "@/server/safety/traffic";
import { hubOf, MAX_FANOUT, notifyUsers, notifyUsersEach, pulseUsers, visibleTabs } from "@/server/hub";
import { blockedHost, loadSafetyLists, maskProfanity } from "@/server/safety/filter";
import {
  ATTACHMENT_MIME,
  MAX_FALLBACK_BYTES,
  type CallCard,
  type CallLog,
  type GeoPoint,
  type CallSignal,
  type ClientMsg,
  type Message,
  type Reactions,
  type ReplyPreview,
  type MediaItem,
  type MediaKind,
  type MediaPage,
  type SearchHit,
  type SearchPage,
  type ServerMsg,
  type VoiceState,
  type VoiceTrack,
} from "./protocol";
import { withBase } from "@/lib/base-path";
import { isOneEmoji } from "@/lib/reactions";
import { linksIn, cleanQuery, queryVariants, SEARCH_PAGE, snippet } from "@/lib/chat-search";
import { SEARCH_QUOTA_HUB } from "./search-quota";
import { replyPreview } from "@/lib/reply-preview";

interface ActiveCall {
  id: string;
  caller: string;
  callee: string;
  video: boolean;
  /** มีผู้เยาว์ในสาย → ส่งต่อเฉพาะ candidate relay + ล้าง IP ใน SDP */
  relay?: boolean;
  state: "ringing" | "active";
  at: number;
  /** ส่ง push สายเข้าไปแล้ว → จบโดยไม่ได้รับ = ส่ง call_end ไปแทนที่ */
  pushed?: boolean;
  /** #call-answer-silent: เวลาที่คนรับกดรับ (ยัง ringing จนกว่า accept มา) → ยืดเวลาหมดอายุ */
  answering?: number;
  /** #call-record: on = อีกฝั่งอนุญาตแล้ว กำลังบันทึก · at = เวลาที่ขอ · recAsks = ขอไปแล้วกี่ครั้งในสายนี้ */
  rec?: { by: string; at: number; on: boolean } | null;
  recAsks?: number;
}
const RING_TIMEOUT_MS = 45_000;
/** #call-bg-keep: socket หลุดระหว่างสายที่รับแล้ว/ห้องเสียง = รอต่อกลับก่อนจบสาย (กดวาง/ถอนสิทธิ์/บล็อก = จบทันที) */
export const CALL_GRACE_MS = 30_000;
/** socket ที่ไม่ ping เกินนี้ (แอปพักหลัง/มือถือหลับ แต่ TCP ยังไม่ขาด) = ไม่นับออนไลน์ (#esport-call-offline) */
export const STALE_SOCKET_MS = 75_000;
const PING = JSON.stringify({ t: "ping" });
const PONG = JSON.stringify({ t: "pong" });
/**
 * เพดานไบต์ที่ client รายงานได้ (#esport-p3 ข้อ 0): บิตเรตรับสูงสุดที่เป็นไปได้ × เวลาที่อยู่ในสาย/ห้อง × จำนวนสตรีม
 * (เผื่อ overhead 25%) — ส่งเลขเกินจริงก็ถูกตัดเหลือเท่านี้ จึงไปปิดวิดีโอของคนอื่นไม่ได้
 */
const RATE_BPS = { audio: 40_000, video: 600_000, screen: 1_400_000 } as const;
const STATS_OVERHEAD = 1.25;
const STATS_GRACE_MS = 60_000; // รายงานรอบสุดท้ายหลังวางสาย/ออกห้องได้ภายใน 60 วิ

/** #typing-status: ส่งสถานะพิมพ์ไปรายการแชท (UserHub) ไม่เกิน 1 ครั้ง/คน/ช่วงนี้ — client ส่งทุก 3 วิ รายการแชทแสดง 5 วิ */
const TYPING_HUB_MS = 4000;
const MAX_CONTENT = 4000;
const MAX_ATTACHMENTS = 10;
const HISTORY_PAGE = 50;
/** #msg-reply: แตะตัวอย่าง → โหลดประวัติไปหาต้นฉบับ รอบละ ≤ 200 ข้อความ และหยุดเมื่อเนื้อหาเกิน ~600 KB (เพดานข้อความ WebSocket) */
const JUMP_PAGE = 200;
const JUMP_BYTES = 600_000;
/** #msg-react: รวม push ของข้อความเดียวกัน 5 วิ · ส่งแล้วเว้น ≥ 60 วิ ต่อข้อความ */
const REACT_PUSH_MS = 5_000;
const REACT_PUSH_GAP_MS = 60_000;
/** #room-media: ข้อความต่อหน้า · เปิดดูได้ต่อคนต่อนาที · แถวที่ไล่ดูต่อหน้า (ข้อความเสียงอยู่ในตารางไฟล์ด้วย ต้องข้าม) */
export const MEDIA_PAGE = 30;
const MEDIA_PER_MIN = 60;
export const MEDIA_SCAN = 300;
/** เงื่อนไขต้องตรงกับดัชนีทุกตัวอักษร (SQLite จึงใช้ดัชนีเฉพาะส่วน = ไม่สแกนทั้งห้อง) */
const MEDIA_WHERE: Record<MediaKind, string> = {
  photo: `deleted_at IS NULL AND instr(attachments, '"att/') > 0`,
  file: `deleted_at IS NULL AND instr(attachments, '"file/') > 0`,
  link: `deleted_at IS NULL AND contact IS NULL AND instr(lower(content), '://') > 0`,
};
/** #msg-pin-star: หมุดต่อห้อง */
const PIN_MAX = 3;
const FLUSH_DELAY_MS = 15_000;
/** แจ้งเตือน push: รวบส่งหลังข้อความ ~1.5 วิ (#esport-discordlike PR-A) */
const PUSH_DELAY_MS = 1_500;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 15; // ทุกบัญชีเท่ากัน (#no-24h-limit · Kelvin 9 ธ.ค. 16:44 "เอาเงื่อนไข 24 hrs ออกทุกฟังก์ชั่น")

interface SocketState {
  userId: string;
  canModerate: boolean;
  /** ปิด "แสดงสถานะออนไลน์" (#esport-profile) — ไม่อยู่ในรายชื่อออนไลน์ที่ส่งให้คนอื่น */
  hidden?: boolean;
  /** เวลาที่ socket ยังมีชีวิตล่าสุด (ตอนเปิด/ส่งข้อความ) · ping ตอบอัตโนมัติไม่ปลุก DO → ใช้ getWebSocketAutoResponseTimestamp */
  at?: number;
  /** หน้าซ่อนอยู่ (จอดับ/สลับแอป · #arena-call-push) — socket ยังไม่ปิดแต่ไม่นับว่า "เห็นห้อง" */
  away?: boolean;
  /** #call-history: หน้ารู้จักการ์ดสายที่คุยจบ (callLog) · หน้าเก่าก่อน deploy = ไม่ได้รับการ์ดนี้เลย */
  cl?: boolean;
}
/** push สายเข้า: ส่งซ้ำทุก ~5 วิ จนครบ 30 วิ (หรือรับ/ปฏิเสธ/วาง) */
export const CALL_PUSH_EVERY_MS = 5_000;
export const CALL_PUSH_FOR_MS = 45_000; // #call-ring-max: ครบเวลาดัง 45 วิ (= RING_TIMEOUT_MS)
/** TTL ของ push สายเข้า = เวลาดังที่เหลือ (ส่งไม่ทันก่อนสายหมด = push service ทิ้งเอง ไม่ดังทีหลัง · #call-ring-max) */
export const callPushTtl = (t0: number, now: number) => Math.max(1, Math.ceil((t0 + CALL_PUSH_FOR_MS - now) / 1000));
/** คนที่เห็นแอปอยู่หน้าอื่น (จาก UserHub) ตอนข้อความเข้า → ไม่ push (แอปเล่นเสียงสั้นเอง) */
const HUB_VISIBLE_MS = 15_000;

export type ForwardItem =
  | { kind: "att"; ext: string; type: string; data: ArrayBuffer }
  | { kind: "file"; ext: string; name: string; voice?: { dur: number; wave: string }; data: ArrayBuffer };
export interface ForwardSource {
  author: string;
  content: string | null;
  sticker_id: string | null;
  location: GeoPoint | null;
  /** #contact-card: user id ของคอนแทค (ส่งต่อแล้วตรวจกติกาซ้ำ) */
  contact: string | null;
  items: ForwardItem[];
  /** ห้องต้นทางเป็น 18+ */
  nsfw: boolean;
}

interface Row {
  id: string;
  seq: number;
  author_id: string;
  content: string | null;
  attachments: string;
  sticker_id: string | null;
  reply_to: string | null;
  edited_at: number | null;
  deleted_at: number | null;
  deleted_by: string | null;
  created_at: number;
  [k: string]: SqlStorageValue;
}

/** ตรวจ + ปัดพิกัด 5 ตำแหน่ง · ความแม่นเป็นเมตรจำนวนเต็ม (1–100 กม.) */
/** #call-history: การ์ดสายที่คุยจบเก็บในคอลัมน์ call เดิม (JSON · ไม่มี migration) แต่ส่งออกเป็นช่อง callLog */
type StoredLog = CallLog & { status: "answered"; cid?: string };
/** การ์ดสายในไฟล์ดาวน์โหลดข้อมูล (PDPA) */
export interface ExportCall {
  kind: "voice" | "video";
  status: CallCard["status"] | "answered";
  dur: number | null;
  group: boolean;
}
function exportCall(v: CallCard | StoredLog): ExportCall {
  const answered = v.status === "answered";
  return { kind: v.video ? "video" : "voice", status: v.status, dur: answered ? (v as StoredLog).dur : null, group: answered ? !!(v as StoredLog).group : false };
}
function callField(v: CallCard | StoredLog): { call: CallCard } | { callLog: CallLog } {
  if (v.status === "answered") return { callLog: { video: !!v.video, dur: Math.max(0, Math.floor(Number(v.dur) || 0)), ...(v.group ? { group: true } : {}) } };
  return { call: v };
}

export function cleanLocation(l: unknown): GeoPoint {
  const o = (l ?? {}) as Record<string, unknown>;
  const lat = Number(o.lat);
  const lng = Number(o.lng);
  const acc = Number(o.acc);
  if (typeof o.lat !== "number" || typeof o.lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error("invalid_location");
  const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
  return { lat: r5(lat), lng: r5(lng), acc: Math.min(100_000, Math.max(1, Math.round(Number.isFinite(acc) ? acc : 0))) };
}

/** #live-location: แถวที่กำลังแชร์ (พิกัดอยู่ที่นี่ที่เดียว · จบ = ลบแถว) */
interface LiveRow {
  id: string;
  user_id: string;
  until: number;
  at: number;
  p: string;
  dest: string | null;
  [k: string]: SqlStorageValue;
}
/** ในคอลัมน์ messages.live · arr = จบเพราะถึงจุดหมาย (รอส่ง/ส่งข้อความ "ถึงแล้ว" ได้) ไม่ส่งให้ client */
type StoredLive = { until: number; end?: number; arr?: true } | { arrive: true };
const liveField = (v: StoredLive) => ("arrive" in v ? { arrive: true as const } : { until: v.until, ...(v.end ? { end: v.end } : {}) });
type LiveOpts = { id: string; until: number; p: GeoPoint; dest: { lat: number; lng: number } | null } | { arrive: true };
function liveExport(r: Row): { start: number; end: number | null } | null {
  const v = r.live ? (JSON.parse(String(r.live)) as StoredLive) : null;
  return v && !("arrive" in v) ? { start: r.created_at, end: v.end ?? null } : null;
}
/** เน็ตหลุดหลังแจ้งถึงแล้ว: ส่งซ้ำได้ภายในเท่านี้ (nonce เดิม = ข้อความเดียว) */
const ARRIVE_RETRY_MS = 10 * 60_000;

const NOT_LOG = `(call IS NULL OR coalesce(json_extract(call, '$.status'), '') <> 'answered')`;
/** #chat-search: เพดานโควตาอ่านของ DO (ดู ChatRoom.search) */
export const SEARCH_SCAN = 10_000;
export const SEARCH_DAY_ROWS = 500_000;
/** สแกนทีละช่วง → หยุดก่อนเกินที่จองไว้เสมอ · 1 ข้อความอ่านได้มากสุดกี่แถว (ตัวข้อความ + แนบ ≤ 10 ชิ้น: รายการแนบ + ชื่อไฟล์ + index) */
const SEARCH_CHUNK = 250;
export const SEARCH_ROW_MAX = 1 + 3 * MAX_ATTACHMENTS;
const SEARCH_PER_MIN = 30;
/** #photo-multi: รูปที่อัปโหลดแล้วไม่ได้ส่งเก็บนานแค่ไหน */
export const UPLOAD_TTL_MS = 24 * 3600_000;

/** #chat-video-p2p: การส่งที่ค้างอยู่ของห้อง (ทีละ 1) · gone = เส้นตายของฝั่งที่หลุดจากห้อง */
interface ActiveVid {
  id: string;
  from: string;
  to: string;
  size: number;
  type: string;
  state: "offered" | "active";
  at: number;
  until: number;
  gone?: number;
  relay?: boolean;
  bytes?: number;
}
export type VidEvent = { id: string; from_id: string; to_id: string; size: number; relay: number; started_at: number; ended_at: number; result: string };
const VID_SIGNALS_MAX = 200;
/** ส่งต่อเฉพาะ SDP ที่มี data channel อย่างเดียว (ห้ามเสียง/ภาพสด) + candidate รูปแบบปกติ */
export function vidSignal(raw: unknown): CallSignal | null {
  const d = (raw ?? {}) as CallSignal;
  if (d.sdp) {
    const { type, sdp } = d.sdp;
    if ((type !== "offer" && type !== "answer") || typeof sdp !== "string" || sdp.length > 20_000) return null;
    const m = sdp.match(/^m=.*$/gm) ?? [];
    return m.length === 1 && m[0].startsWith("m=application ") ? { sdp: { type, sdp } } : null;
  }
  const c = d.candidate;
  if (!c || typeof c.candidate !== "string" || c.candidate.length > 1000) return null;
  return { candidate: { candidate: c.candidate, sdpMid: typeof c.sdpMid === "string" ? c.sdpMid.slice(0, 32) : null, sdpMLineIndex: typeof c.sdpMLineIndex === "number" ? c.sdpMLineIndex : null } };
}

export class ChatRoom extends DurableObject<Env> {
  private sql: SqlStorage;
  private rate = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // ช่วงย้าย D1 (#esport-d1-apac): DO ห้ามเขียน D1 (กัน D1 เก่าเปลี่ยนหลัง export → checksum ไม่ตรง) · secret เปลี่ยน = DO เริ่มใหม่อ่านค่านี้
    if (env.D1_READONLY === "1") (this as unknown as { env: Env }).env = { ...env, DB: timeDb(env.DB, { d1: 0, d1Ms: 0, readonly: true }) };
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        seq         INTEGER PRIMARY KEY AUTOINCREMENT,
        id          TEXT NOT NULL UNIQUE,
        author_id   TEXT NOT NULL,
        content     TEXT,
        attachments TEXT NOT NULL DEFAULT '[]',
        sticker_id  TEXT,
        reply_to    TEXT,
        nonce       TEXT,
        edited_at   INTEGER,
        deleted_at  INTEGER,
        deleted_by  TEXT,
        created_at  INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS messages_nonce ON messages (author_id, nonce) WHERE nonce IS NOT NULL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS files (key TEXT PRIMARY KEY, author TEXT NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS file_chunks (key TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (key, idx));
      CREATE TABLE IF NOT EXISTS translations (message_id TEXT NOT NULL, lang TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (message_id, lang));
      CREATE TABLE IF NOT EXISTS push_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, author TEXT NOT NULL, target TEXT, content TEXT, created_at INTEGER NOT NULL);
      -- #msg-reply: หาข้อความที่ตอบกลับต้นฉบับ (แก้/ลบต้นฉบับ → อัปเดตตัวอย่าง)
      CREATE INDEX IF NOT EXISTS messages_reply ON messages (reply_to) WHERE reply_to IS NOT NULL;
      -- #msg-react: 1 คน 1 อีโมจิต่อข้อความ · notify_at = รอแจ้งเจ้าของข้อความ (null = แจ้งแล้ว/ไม่ต้องแจ้ง)
      CREATE TABLE IF NOT EXISTS reactions (message_id TEXT NOT NULL, user_id TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL, notify_at INTEGER, PRIMARY KEY (message_id, user_id));
      CREATE INDEX IF NOT EXISTS reactions_user ON reactions (user_id);
      CREATE INDEX IF NOT EXISTS reactions_notify ON reactions (notify_at) WHERE notify_at IS NOT NULL;
      CREATE TABLE IF NOT EXISTS react_push (message_id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      -- #msg-pin-star: หมุดของห้อง (ทุกคนเห็น · ≤ PIN_MAX) เก็บแค่ id · เนื้อหาอ่านจากข้อความปัจจุบันทุกครั้ง
      CREATE TABLE IF NOT EXISTS pins (message_id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      -- รูปแนบสำรองเมื่อยังไม่เปิด R2 (#esport-p1) · key เดียวกับ R2
      -- ห้องเสียงกลุ่ม (channel): ผู้ร่วม + track ที่ส่งขึ้น SFU (#esport-p2)
      CREATE TABLE IF NOT EXISTS voice (user_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, joined_at INTEGER NOT NULL, tracks TEXT NOT NULL DEFAULT '[]');
      -- #photo-multi: รูปที่อัปโหลดแล้วยังไม่ถูกส่ง · ส่งแล้ว = ลบแถว · ค้างเกิน UPLOAD_TTL_MS = ลบรูป (gone = 1 กันส่งรูปที่ลบไปแล้ว)
      CREATE TABLE IF NOT EXISTS uploads (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0);
      -- #live-location: จุดล่าสุดจุดเดียวต่อคน เขียนทับ ไม่เก็บเส้นทาง · จบ = ลบแถวทันที
      CREATE TABLE IF NOT EXISTS live (id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, until INTEGER NOT NULL, at INTEGER NOT NULL, p TEXT NOT NULL, dest TEXT);
      CREATE TABLE IF NOT EXISTS blobs (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
    `);
    // #chat-translate-better: รุ่นโมเดลของคำแปล (null = ก่อนมีช่องนี้ = m2m100) · ต่อท้าย "!" = ตัวหลักรุ่นนั้นลองแล้วไม่ผ่านตัวตรวจ ไม่ต้องลองซ้ำ
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(translations)").toArray().some((c) => c.name === "model")) this.sql.exec("ALTER TABLE translations ADD COLUMN model TEXT");
    // ข้อความเสียง (#esport-voice-msg): ความยาว + คลื่นเสียง + ผลถอดความ (cache ต่อคลิป ลบพร้อมคลิป)
    const fcols = this.sql.exec<{ name: string }>("PRAGMA table_info(files)").toArray().map((c) => c.name);
    if (!fcols.includes("dur")) this.sql.exec("ALTER TABLE files ADD COLUMN dur INTEGER");
    if (!fcols.includes("wave")) this.sql.exec("ALTER TABLE files ADD COLUMN wave TEXT");
    this.sql.exec("CREATE TABLE IF NOT EXISTS transcripts (key TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL)");
    // #stt-correct: เจ้าของเสียงแก้คำถอด → text = คำที่แก้ · orig = คำที่เครื่องถอดครั้งแรก (เก็บไว้ไม่ทับ) · lang = ภาษาที่ใช้ถอด
    const tcols = this.sql.exec<{ name: string }>("PRAGMA table_info(transcripts)").toArray().map((c) => c.name);
    if (!tcols.includes("orig")) this.sql.exec("ALTER TABLE transcripts ADD COLUMN orig TEXT");
    if (!tcols.includes("edited_at")) this.sql.exec("ALTER TABLE transcripts ADD COLUMN edited_at INTEGER");
    if (!tcols.includes("raw")) this.sql.exec("ALTER TABLE transcripts ADD COLUMN raw TEXT"); // #stt-room-accuracy: คำดิบก่อนเกลา (null = ไม่ได้เกลา)
    if (!tcols.includes("lang")) this.sql.exec("ALTER TABLE transcripts ADD COLUMN lang TEXT");
    if (!tcols.includes("redo")) this.sql.exec("ALTER TABLE transcripts ADD COLUMN redo INTEGER"); // #stt-spoken-lang: ถอดใหม่ไปกี่ครั้ง
    // การ์ดสายที่ไม่ได้รับ (#esport-call-offline)
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "call")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN call TEXT");
    }
    // แชร์ตำแหน่ง (#chat-composer-plus): JSON {lat,lng,acc} · เก็บในข้อความเท่านั้น
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "location")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN location TEXT");
    }
    // #msg-forward: ป้าย "ส่งต่อ" (ไม่เก็บว่าใครส่งเดิม/มาจากห้องไหน)
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "forwarded")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN forwarded INTEGER");
    }
    // #contact-card: คอนแทค = user id ของโปรไฟล์ใน AaiixZ เท่านั้น (ชื่อ/รูปดึงสดตอนแสดง)
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "contact")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN contact TEXT");
    }
    // #live-location: เวลาเริ่ม/จบของการ์ดเท่านั้น (ห้ามใส่พิกัด)
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "live")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN live TEXT");
    }
    // #chat-video-p2p: บรรทัดบันทึก (1 = ส่งแล้ว · 0 = ไม่สำเร็จ) + เหตุการณ์แนวเดียวกับข้อมูลจราจร (ใคร ถึงใคร เวลา ขนาด ผล · ไม่มีเนื้อหา/ชื่อไฟล์)
    if (!this.sql.exec<{ name: string }>("PRAGMA table_info(messages)").toArray().some((c) => c.name === "vid")) {
      this.sql.exec("ALTER TABLE messages ADD COLUMN vid INTEGER");
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS vid_log (id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, size INTEGER NOT NULL, relay INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, result TEXT NOT NULL)");
    // heartbeat: ตอบ ping โดยไม่ปลุก DO (ไม่กินโควตา request ของ Free) · เวลาล่าสุดอ่านได้จาก getWebSocketAutoResponseTimestamp
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  // ───────── ข้อมูลห้อง ─────────

  private get room(): string | null {
    const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'room'").toArray()[0];
    return r?.value ?? null;
  }

  /** ผูก DO กับชื่อห้องครั้งแรก · ห้ามเปลี่ยนห้องภายหลัง */
  private ensureRoom(room: string) {
    const cur = this.room;
    if (cur === room) return;
    if (cur !== null) throw new Error("room_mismatch");
    this.sql.exec("INSERT INTO meta (key, value) VALUES ('room', ?)", room);
  }

  private toMessage(r: Row, revealDeleted = false, withReply = true): Message {
    const hidden = r.deleted_at !== null && !revealDeleted;
    return {
      id: r.id,
      seq: r.seq,
      author_id: r.author_id,
      content: hidden ? null : r.content,
      attachments: hidden ? [] : (JSON.parse(r.attachments) as string[]),
      files: hidden ? [] : this.fileMetas(JSON.parse(r.attachments) as string[]),
      sticker_id: hidden ? null : r.sticker_id,
      reply_to: r.reply_to,
      ...(withReply && r.reply_to && !hidden ? { reply: this.replyOf(r.reply_to) } : {}),
      edited_at: r.edited_at,
      deleted_at: r.deleted_at,
      created_at: r.created_at,
      ...(r.forwarded ? { forwarded: true } : {}),
      ...(r.contact ? { contact: hidden ? null : { id: String(r.contact) } } : {}),
      ...(r.call ? callField(JSON.parse(String(r.call)) as CallCard | StoredLog) : {}),
      ...(r.vid !== null && r.vid !== undefined ? { vid: { ok: r.vid === 1 } } : {}),
      ...(r.location ? { location: hidden ? null : (JSON.parse(String(r.location)) as GeoPoint) } : {}),
      ...(r.live ? { live: hidden ? null : liveField(JSON.parse(String(r.live)) as StoredLive) } : {}),
    };
  }

  /** #msg-reply: ตัวอย่างจากแถวปัจจุบัน (ลบแล้ว = ไม่มีเนื้อหา · แถวหายไปกับบัญชีที่ลบ = เหมือนถูกลบ) */
  private replyOf(id: string): ReplyPreview {
    const o = this.row(id);
    return o ? replyPreview(this.toMessage(o, false, false)) : { id, kind: "text", deleted: true };
  }

  /** ต้นฉบับถูกแก้/ลบ → ทุกหน้าเปลี่ยนตัวอย่างทันที */
  private replySrcChanged(id: string) {
    if (this.sql.exec("SELECT 1 FROM messages WHERE reply_to = ? LIMIT 1", id).toArray().length) this.broadcast({ t: "reply_src", reply: this.replyOf(id) });
  }

  private row(id: string): Row | null {
    return this.sql.exec<Row>("SELECT * FROM messages WHERE id = ?", id).toArray()[0] ?? null;
  }

  // ───────── WebSocket ─────────

  /** เรียกจาก Worker หลังตรวจ session + roomAccess แล้วเท่านั้น (header ตั้งโดย Worker ไม่ใช่ client) */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const userId = request.headers.get("x-eh-user");
    const room = request.headers.get("x-eh-room");
    if (!userId || !room) return new Response("bad request", { status: 400 });
    this.ensureRoom(room);
    const hidden = await this.reactHidden(userId); // ก่อนรับ socket: hello ต้องส่งก่อนข้อความสดอื่นเสมอ
    const live = await this.livePoints(userId);
    const pins = this.pins();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [userId]);
    server.serializeAttachment({ userId, canModerate: request.headers.get("x-eh-mod") === "1", hidden: request.headers.get("x-eh-hidden") === "1", away: request.headers.get("x-eh-away") === "1", cl: request.headers.get("x-eh-cl") === "1", at: Date.now() } satisfies SocketState);
    this.send(server, { t: "hello", room, history: this.withReactions(this.history(null, HISTORY_PAGE, request.headers.get("x-eh-cl") === "1"), userId, hidden), online: this.online(), ...(pins.length ? { pins } : {}), ...(live.length ? { live } : {}) });
    if (request.headers.get("x-eh-cl") === "1") this.ctx.waitUntil(this.sendStars(server, userId, room));
    this.broadcast({ t: "presence", online: this.online() });
    // #call-ghost-resume: หน้าใหม่บอกว่ายังถือสาย/ห้องเสียงอยู่ไหม (ไม่มี header = หน้าเก่าก่อน deploy → ถือว่ายังถืออยู่)
    const holdH = request.headers.get("x-eh-hold");
    const voiceH = request.headers.get("x-eh-voice");
    const hadGrace = this.resumeFromGrace(server, userId, holdH === null ? undefined : holdH || null, voiceH === null ? undefined : voiceH === "1");
    // ห้องเสียง/สายกลุ่มกำลังคุย → แถบ "แตะเพื่อเข้า" ขึ้นทันทีที่เปิดห้อง
    const vs = this.voiceState();
    if (vs.participants.length || hadGrace) this.send(server, { t: "voice", state: vs });
    // เปิดแอปจากแจ้งเตือนสายเข้า → เด้งหน้ารับสายทันที
    const c = this.getCall();
    if (c && c.state === "ringing" && c.callee === userId) {
      this.send(server, { t: "call", action: "invite", callId: c.id, from: c.caller, video: c.video });
      this.send(server, { t: "call", action: "limits", callId: c.id, relay: !!c.relay, video: c.video });
      this.sendTo(c.caller, { t: "call", action: "ringing", callId: c.id, here: true, push: false });
    }
    await this.vidBack(server, userId);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const st = ws.deserializeAttachment() as SocketState;
    if (Date.now() - (st.at ?? 0) > 20_000) ws.serializeAttachment({ ...st, at: Date.now() });
    let msg: ClientMsg;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return this.send(ws, { t: "error", code: "bad_json" });
    }
    try {
      switch (msg.t) {
        case "ping":
          return this.send(ws, { t: "pong" });
        case "vis":
          ws.serializeAttachment({ ...st, away: !!msg.hidden, at: Date.now() });
          return;
        case "typing": {
          // #typing-status: ปิด "แสดงสถานะออนไลน์" = ไม่บอกใครว่ากำลังพิมพ์/อัดเสียง · ไม่บันทึกลง D1
          if (st.hidden) return;
          const kind = msg.kind === "voice" ? "voice" : undefined;
          this.broadcast({ t: "typing", user_id: st.userId, ...(kind ? { kind } : {}) }, ws);
          return this.typingToHubs(st.userId, kind);
        }
        case "history":
          return this.send(ws, { t: "history", messages: this.withReactions(this.jumpHistory(msg.before ?? null, msg.to ?? null, !!st.cl), st.userId, await this.reactHidden(st.userId)) });
        case "window":
          return this.send(ws, await this.windowOf(st.userId, msg.around, msg.after, !!st.cl));
        case "react":
          await this.react(this.room!, st.userId, msg.id, msg.emoji);
          return;
        case "pin":
          await this.pin(this.room!, st.userId, msg.id, msg.on === true);
          return;
        case "read": {
          const at = Date.now();
          await this.markRead(st.userId, at);
          // ติ๊กอ่านแล้ว (#esport-friends) — ส่งเฉพาะใน DM · ฝั่งใดปิด "แสดงว่าอ่านแล้ว" = ไม่ส่ง (#arena-wa-mode ข้อ 2)
          if (this.room?.startsWith("dm:")) {
            const peer = await this.dmPeer(st.userId);
            if (!peer || (await receiptsOn(this.env.DB, st.userId, peer))) this.broadcast({ t: "read", user_id: st.userId, at });
          }
          return;
        }
        case "send": {
          const m = await this.sendMessage(this.room!, st.userId, msg);
          this.send(ws, { t: "ack", nonce: msg.nonce, id: m.id });
          return;
        }
        case "edit":
          await this.editMessage(st.userId, msg.id, msg.content);
          return;
        case "delete":
          await this.hideMessage(msg.id, st.userId, false);
          return;
        case "live":
          await this.liveUpdate(this.room!, st.userId, msg.id, msg.p);
          return;
        case "call":
          await this.onCall(ws, st.userId, msg);
          return;
        case "media_stats":
          this.addStats(st.userId, msg.kind, msg.bytes);
          await this.scheduleFlush();
          return;
        case "vid":
          await this.onVid(ws, st.userId, msg);
          return;
        case "call_mb":
          await this.saveCallMb(st.userId, msg as unknown as Record<string, unknown>);
          return;
        default:
          return this.send(ws, { t: "error", code: "unknown_type" });
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : "error";
      if (code === "room_forbidden") ws.close(4003, "forbidden");
      else this.send(ws, { t: "error", code, nonce: "nonce" in msg ? msg.nonce : undefined });
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "bye");
    } catch {
      // ปิดแล้ว
    }
    this.broadcast({ t: "presence", online: this.online(ws) });
    // หลุดครบทุก socket → ออกจากสาย/ห้องเสียง · อยู่ในสายที่รับแล้ว/ห้องเสียง = รอต่อกลับ CALL_GRACE_MS ก่อน (#call-bg-keep)
    const uid = (ws.deserializeAttachment() as SocketState | null)?.userId;
    if (uid && !this.online(ws, true).includes(uid)) {
      await this.graceOrDrop(uid);
      await this.vidAway(uid);
    }
  }

  async webSocketError(ws: WebSocket) {
    this.broadcast({ t: "presence", online: this.online(ws) });
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // socket ปิดไปแล้ว
    }
  }

  private broadcast(msg: ServerMsg, except?: WebSocket, onlyCl = false) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      if (onlyCl && !(ws.deserializeAttachment() as SocketState | null)?.cl) continue;
      try {
        ws.send(data);
      } catch {
        // ข้าม
      }
    }
  }

  /** รายชื่อออนไลน์ที่ส่งให้ client (ไม่รวมคนปิดสถานะออนไลน์) · withHidden = ใช้ภายใน DO (เช่นส่งสาย) */
  private online(exclude?: WebSocket, withHidden = false): string[] {
    const ids = new Set<string>();
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      const st = ws.deserializeAttachment() as SocketState;
      if (st.hidden && !withHidden) continue;
      if (!this.alive(ws, st, now)) continue;
      ids.add(st.userId);
    }
    return [...ids];
  }

  /** คนที่ "เห็นห้องนี้อยู่จริง" = socket มีชีวิต + หน้าไม่ซ่อน (รวมคนที่ซ่อนสถานะออนไลน์) — ไม่ต้อง push */
  private present(now = Date.now()): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const st = ws.deserializeAttachment() as SocketState;
      if (st.away || !this.alive(ws, st, now)) continue;
      ids.add(st.userId);
    }
    return ids;
  }

  /** socket ยังมีคนอยู่จริง: ping ล่าสุด/ส่งข้อความล่าสุด ไม่เกิน STALE_SOCKET_MS (แอปที่พักหลังไม่นับ) */
  private alive(ws: WebSocket, st: SocketState, now = Date.now()): boolean {
    let ping = 0;
    try {
      ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    } catch {
      ping = 0;
    }
    return now - Math.max(st.at ?? now, ping) <= STALE_SOCKET_MS;
  }

  // ───────── ตรวจสิทธิ์ (ทุกครั้ง กับ D1) ─────────

  private async authorize(userId: string) {
    const room = this.room;
    if (!room) throw new Error("room_forbidden");
    const access = await roomAccess(this.env.DB, userId, room);
    if (!access || !(await isActive(this.env.DB, userId))) throw new Error("room_forbidden");
    return access;
  }

  /** ลิงก์ในรายการดำ = ส่งไม่ได้ · คำหยาบ = *** (ตามค่าตั้งเซิร์ฟเวอร์ · DM เปิดเสมอ) */
  private async screen(text: string, filterOn: boolean): Promise<string> {
    const lists = await loadSafetyLists(this.env.DB);
    if (blockedHost(text, lists.domains)) throw new Error("blocked_link");
    return filterOn ? maskProfanity(text, lists.words).text : text;
  }

  private searches = new Map<string, number[]>();
  private rateLimit(userId: string) {
    const now = Date.now();
    const hits = (this.rate.get(userId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (hits.length >= RATE_MAX) throw new Error("rate_limited");
    hits.push(now);
    this.rate.set(userId, hits);
  }

  // ───────── RPC (เรียกจาก Worker/services และจาก WebSocket) ─────────

  async sendMessage(
    room: string,
    userId: string,
    input: { nonce?: string; content?: string | null; attachments?: string[]; sticker_id?: string | null; reply_to?: string | null; location?: GeoPoint | null },
    /** #msg-forward / #contact-card: ตั้งได้จาก services/forward · services/contacts เท่านั้น (HTTP/WebSocket ส่งแค่ input) */
    opts: { forwarded?: boolean; contact?: string; live?: LiveOpts } = {},
  ): Promise<Message> {
    this.ensureRoom(room);
    const access = await this.authorize(userId);
    if (!access.canPost) throw new Error(access.timeoutUntil ? "timed_out" : access.kind === "channel" ? "announcements_only" : "blocked");
    this.rateLimit(userId);
    if (input.nonce) {
      const dup = this.sql.exec<Row>("SELECT * FROM messages WHERE author_id = ? AND nonce = ?", userId, input.nonce).toArray()[0];
      if (dup) return this.toMessage(dup);
    }
    const content = input.content?.trim() ? input.content.trim() : null;
    if (content && content.length > MAX_CONTENT) throw new Error("content_too_long");
    const attachments = input.attachments ?? [];
    if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS) throw new Error("too_many_attachments");
    const prefix = `att/${access.kind}/${access.id}/${userId}/`;
    const filePrefix = `file/${access.kind}/${access.id}/${userId}/`;
    for (const key of attachments) {
      if (typeof key !== "string" || key.includes("..")) throw new Error("invalid_attachment");
      if (key.startsWith(filePrefix)) {
        // ไฟล์ทั่วไป (#esport-files): ต้องอัปโหลดเข้าห้องนี้โดยผู้ส่งเอง และยังไม่หมดอายุ
        const f = this.sql.exec<{ gone: number }>("SELECT gone FROM files WHERE key = ? AND author = ?", key, userId).toArray()[0];
        if (!f || f.gone) throw new Error("invalid_attachment");
        continue;
      }
      if (!key.startsWith(prefix)) throw new Error("invalid_attachment");
      const ext = key.split(".").pop() ?? "";
      if (!Object.values(ATTACHMENT_MIME).includes(ext)) throw new Error("invalid_attachment");
      if (this.sql.exec("SELECT 1 FROM uploads WHERE key = ? AND gone = 1", key).toArray().length) throw new Error("photo_expired");
    }
    if (input.sticker_id && !(await isPublishedSticker(this.env.DB, input.sticker_id))) throw new Error("invalid_sticker");
    const location = input.location == null ? null : cleanLocation(input.location);
    if (location && (attachments.length || input.sticker_id)) throw new Error("invalid_location");
    if (opts.contact && (attachments.length || input.sticker_id || location || !content)) throw new Error("invalid_contact");
    if (!content && attachments.length === 0 && !input.sticker_id && !location && !opts.live) throw new Error("empty_message");
    const safeContent = content ? await this.screen(content, access.profanityFilter !== false) : null;
    // #msg-reply: ต้นฉบับต้องอยู่ในห้องนี้ (DO แยกต่อห้อง) · การ์ดสายตอบกลับไม่ได้ · ต้นฉบับเพิ่งถูกลบ = ส่งได้ ขึ้น "ข้อความถูกลบแล้ว"
    if (input.reply_to != null) {
      const src = typeof input.reply_to === "string" ? this.row(input.reply_to) : null;
      if (!src || src.call || src.vid !== null) throw new Error("invalid_reply");
    }
    // #photo-multi: ตรวจซ้ำหลัง await สุดท้าย — คำขอยกเลิกอาจลบรูปไประหว่างรอ (ตั้งแต่ตรงนี้ถึง INSERT ไม่มี await)
    if (attachments.some((k) => this.sql.exec("SELECT 1 FROM uploads WHERE key = ? AND gone = 1", k).toArray().length)) throw new Error("photo_expired");

    const share = opts.live && "id" in opts.live ? opts.live : null;
    const id = share?.id ?? crypto.randomUUID();
    const now = Date.now();
    this.sql.exec(
      `INSERT INTO messages (id, author_id, content, attachments, sticker_id, reply_to, nonce, created_at, location, forwarded, contact, live)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      safeContent,
      JSON.stringify(attachments),
      input.sticker_id ?? null,
      input.reply_to ?? null,
      input.nonce ?? null,
      now,
      location ? JSON.stringify(location) : null,
      opts.forwarded ? 1 : null,
      opts.contact ?? null,
      opts.live ? JSON.stringify(share ? { until: share.until } : { arrive: true }) : null,
    );
    if (share) this.sql.exec("INSERT OR REPLACE INTO live (id, user_id, until, at, p, dest) VALUES (?, ?, ?, ?, ?, ?)", id, userId, share.until, now, JSON.stringify(share.p), share.dest ? JSON.stringify(share.dest) : null);
    for (const k of attachments) this.sql.exec("DELETE FROM uploads WHERE key = ?", k); // ส่งแล้ว = ไม่ใช่รูปค้าง
    const m = this.toMessage(this.row(id)!);
    this.broadcast({ t: "message", message: m });
    if (share) this.sendLive(id);
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_message_at', ?)", String(now));
    // รายการแชทแบบ WhatsApp (#esport-friends): ข้อความล่าสุดตัดสั้น เขียน D1 พร้อม last_message_at
    // รายการแชท: "🎤 0:12" (เสียง) · "📎 ชื่อไฟล์" (ไฟล์) · "📷" (รูป)
    const voiceDur = attachments.length ? this.fileMetas(attachments).find((f) => f.voice)?.voice?.dur : undefined;
    const fileName = attachments.length ? this.fileMetas(attachments).find((f) => !f.voice)?.name : undefined;
    const clock = (ms: number) => {
      const s = Math.max(1, Math.round(ms / 1000));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const preview = safeContent
      ? safeContent.replace(/\s+/g, " ").slice(0, 80)
      : opts.live
        ? share ? "📡" : "🏁"
        : location
        ? "📍"
        : voiceDur
        ? `🎤 ${clock(voiceDur)}`
        : fileName
          ? `📎 ${fileName.slice(0, 60)}`
          : attachments.length
            ? `📷${attachments.length > 1 ? ` ${attachments.length}` : ""}`
            : input.sticker_id
              ? "🙂"
              : "";
    // #chat-list-icons: คนพิมพ์ 📞 เองต้องไม่ขึ้นเป็นสายที่ไม่ได้รับ · คิว push ใช้ค่าเดียวกัน (#notify-look แปลงเป็นคำตอนส่ง)
    const listPreview = safeContent && !opts.contact ? typedPreview(preview) : preview;
    this.setLastPreview({ id, author: userId, text: listPreview });
    // นับข้อความต่อเกม (#esport-p3): สะสมใน DO แล้วเขียน D1 ครั้งเดียวตอน alarm
    this.sql.exec("INSERT INTO meta (key, value) VALUES ('msg_count', '1') ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + 1");
    await this.queuePush("msg", userId, id, preview === "🙂" && input.sticker_id ? stickerPush(input.sticker_id) : listPreview); // target = id ข้อความ (mid ใน payload · #icon-badge-count-chat)
    // รายการแชทของสมาชิกอัปเดตเองทันที (#esport-realtime) — ไม่รอ push/ไม่ต้องรีเฟรช
    this.ctx.waitUntil(this.notifyChat(userId, now, listPreview, safeContent).catch(() => {}));
    await this.scheduleFlush();
    return m;
  }

  async editMessage(userId: string, id: string, content: string): Promise<Message> {
    const access = await this.authorize(userId);
    if (!access.canPost) throw new Error(access.timeoutUntil ? "timed_out" : "forbidden");
    const r = this.row(id);
    if (!r || r.author_id !== userId) throw new Error("forbidden");
    if (r.deleted_at !== null) throw new Error("message_deleted");
    if (r.contact || r.live || r.vid !== null) throw new Error("forbidden"); // #contact-card / #live-location / #chat-video-p2p: การ์ดแก้ไม่ได้ (ลบได้)
    const c = content?.trim();
    if (!c && JSON.parse(r.attachments).length === 0 && !r.sticker_id && !r.location) throw new Error("empty_message");
    if (c && c.length > MAX_CONTENT) throw new Error("content_too_long");
    this.sql.exec("DELETE FROM translations WHERE message_id = ?", id);
    this.sql.exec("UPDATE messages SET content = ?, edited_at = ? WHERE id = ?", c ? await this.screen(c, access.profanityFilter !== false) : null, Date.now(), id);
    const m = this.toMessage(this.row(id)!);
    this.broadcast({ t: "update", message: m });
    this.replySrcChanged(id);
    if (this.isPinned(id)) this.pinsChanged();
    const lp = this.lastPreview();
    if (lp?.id === id && m.content) {
      this.setLastPreview({ ...lp, text: typedPreview(m.content.replace(/\s+/g, " ").slice(0, 80)) });
      await this.scheduleFlush();
    }
    return m;
  }

  /**
   * ลบ = ซ่อน (เก็บเนื้อหาไว้ให้คิวรีวิว) · ผู้เขียน หรือ owner/admin ของเซิร์ฟเวอร์ หรือแอดมินระบบ (bypassAsAppAdmin)
   * bypassAsAppAdmin ต้องถูกตั้งโดย services/reports หลัง requireAppAdmin แล้วเท่านั้น
   */
  async hideMessage(id: string, userId: string, bypassAsAppAdmin: boolean): Promise<boolean> {
    const r = this.row(id);
    if (!r) return false;
    if (!bypassAsAppAdmin) {
      const access = await this.authorize(userId);
      if (r.author_id !== userId && !access.canModerate) throw new Error("forbidden");
    }
    if (r.deleted_at !== null) return true;
    this.liveEnd((l) => l.id === id);
    this.sql.exec("UPDATE messages SET deleted_at = ?, deleted_by = ? WHERE id = ?", Date.now(), userId, id);
    this.sql.exec("DELETE FROM translations WHERE message_id = ?", id); // ข้อความถูกซ่อน = ลบคำแปลด้วย
    this.sql.exec("DELETE FROM reactions WHERE message_id = ?", id); // #msg-react: อีโมจิหายไปกับข้อความ (รวม push ที่รอ)
    this.sql.exec("DELETE FROM react_push WHERE message_id = ?", id);
    await this.dropFiles((JSON.parse(r.attachments) as string[]).filter((k) => k.startsWith("file/"))); // ลบข้อความ = ลบไฟล์ (#esport-files)
    // ยกเลิก URL สุ่มของรูปในข้อความที่ถูกลบ (cache ฝั่ง CDN หมดเองภายใน ≤ 1 ชม.)
    const keys = JSON.parse(r.attachments) as string[];
    if (keys.length) {
      await this.env.DB.prepare(`DELETE FROM media_tokens WHERE r2_key IN (${keys.map(() => "?").join(",")})`).bind(...keys).run();
    }
    // แอดมินเซิร์ฟเวอร์ลบข้อความคนอื่น → log การกระทำ
    const room = this.room;
    if (!bypassAsAppAdmin && r.author_id !== userId && room?.startsWith("channel:")) {
      await this.env.DB.prepare(
        `INSERT INTO mod_log (id, server_id, actor_id, action, target_user, target_ref, created_at)
         SELECT ?, server_id, ?, 'delete_message', ?, ?, ? FROM channels WHERE id = ?`,
      )
        .bind(crypto.randomUUID(), userId, r.author_id, `${room}/${id}`, Date.now(), room.slice("channel:".length))
        .run();
    }
    this.broadcast({ t: "update", message: this.toMessage(this.row(id)!) });
    this.replySrcChanged(id);
    this.dropPins(id);
    await this.clearPreviewIf((p) => p.id === id);
    return true;
  }

  /** ใช้ตอนรายงาน/รีวิว (ผู้เรียกตรวจสิทธิ์แล้ว) · revealDeleted = เห็นเนื้อหาที่ถูกซ่อน */
  async getMessage(id: string, revealDeleted: boolean): Promise<(Message & { deleted_by: string | null }) | null> {
    const r = this.row(id);
    return r ? { ...this.toMessage(r, revealDeleted, false), deleted_by: r.deleted_by } : null;
  }

  /** ประวัติข้อความ (ผู้เรียกตรวจสิทธิ์แล้ว) */
  history(before: number | null, limit = HISTORY_PAGE, cl = true): Message[] {
    // #call-history: หน้าเก่า (ไม่บอก cl) ไม่ได้รับการ์ดสายที่คุยจบ — กันขึ้นว่า "สายที่ไม่ได้รับ"/ฟองว่าง
    const w = cl ? "1" : NOT_LOG;
    const rows = before
      ? this.sql.exec<Row>(`SELECT * FROM messages WHERE seq < ? AND ${w} ORDER BY seq DESC LIMIT ?`, before, limit).toArray()
      : this.sql.exec<Row>(`SELECT * FROM messages WHERE ${w} ORDER BY seq DESC LIMIT ?`, limit).toArray();
    return rows.reverse().map((r) => this.toMessage(r));
  }

  async historyFor(room: string, userId: string, before: number | null, cl = false): Promise<Message[]> {
    this.ensureRoom(room);
    await this.authorize(userId);
    return this.withReactions(this.history(before, HISTORY_PAGE, cl), userId, await this.reactHidden(userId));
  }

  /** #msg-reply: หาต้นฉบับที่ seq = to → รอบละมากขึ้น (≥ 1 หน้าเสมอ) */
  private jumpHistory(before: number | null, to: number | null, cl: boolean): Message[] {
    if (!before || !Number.isSafeInteger(to) || to! >= before) return this.history(before, HISTORY_PAGE, cl);
    const list = this.history(before, Math.min(JUMP_PAGE, Math.max(HISTORY_PAGE, before - to! + 10)), cl);
    let bytes = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      bytes += 400 + 3 * ((list[i].content?.length ?? 0) + (list[i].reply?.text?.length ?? 0));
      if (bytes > JUMP_BYTES && list.length - i >= HISTORY_PAGE) return list.slice(i);
    }
    return list;
  }

  // ═════════════════════ ค้นหาในห้อง (#chat-search · issue #207) ═════════════════════

  /** หน้าต่างข้อความรอบ seq ที่ค้นเจอ/ต้นฉบับ — ไม่ต้องโหลดทุกข้อความตั้งแต่ล่าสุดลงไป */
  private async windowOf(userId: string, around: unknown, after: unknown, cl: boolean): Promise<ServerMsg> {
    const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
    const [mid, from] = [n(around), n(after)];
    const next = (seq: number, limit: number) =>
      this.sql
        .exec<Row>(`SELECT * FROM messages WHERE seq > ? AND ${cl ? "1" : NOT_LOG} ORDER BY seq LIMIT ?`, seq, limit)
        .toArray()
        .map((r) => this.toMessage(r));
    let list: Message[];
    if (from !== null) list = next(from, HISTORY_PAGE);
    else if (mid !== null) list = [...this.history(mid + 1, HISTORY_PAGE / 2, cl), ...next(mid, HISTORY_PAGE / 2)];
    else list = this.history(null, HISTORY_PAGE, cl);
    const last = list.at(-1)?.seq ?? from ?? 0;
    return { t: "window", messages: this.withReactions(list, userId, await this.reactHidden(userId)), append: from !== null, latest: !next(last, 1).length };
  }

  /**
   * ค้นข้อความ + ชื่อไฟล์ (ไม่เจอข้อความที่ลบ · การ์ดสาย · คอนแทค) ใหม่ → เก่า
   * ทุกแถวที่สแกนนับโควตาอ่านฟรีของ DO (5 ล้านแถว/วัน รวมทั้งระบบ) → ต่อครั้ง ≤ SEARCH_SCAN แล้วให้กดค้นต่อ · ต่อห้องต่อวัน ≤ SEARCH_DAY_ROWS
   * · รวมทั้งระบบ + ต่อคนต่อวัน = search-quota.ts (#chat-search-cap)
   */
  async search(room: string, userId: string, query: string, before: number | null): Promise<SearchPage> {
    if (this.room !== room) this.ensureRoom(room);
    await this.authorize(userId);
    const q = cleanQuery(query);
    if (!q) throw new Error("search_too_short");
    const now = Date.now();
    const recent = (this.searches.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= SEARCH_PER_MIN) throw new Error("rate_limited");
    this.searches.set(userId, [...recent, now]);
    const day = new Date(now).toISOString().slice(0, 10);
    const [d, n] = (this.meta("search_day") ?? "").split("|");
    const used = d === day ? Number(n) || 0 : 0;
    if (used >= SEARCH_DAY_ROWS) throw new Error("search_limit");

    const top = before ?? (this.sql.exec<{ m: number | null }>("SELECT max(seq) AS m FROM messages").one().m ?? 0) + 1;
    if (top <= 1) return { hits: [], next: null };
    // #chat-search-cap: จองโควตารวมทั้งระบบ + ต่อคนก่อนอ่าน · ถามไม่ได้ = งดค้น (ไม่ปล่อยผ่าน)
    const chunkMax = SEARCH_CHUNK * SEARCH_ROW_MAX;
    const want = Math.min((top - 1) * SEARCH_ROW_MAX, SEARCH_SCAN + chunkMax);
    const quota = this.env.USER_HUB.get(this.env.USER_HUB.idFromName(SEARCH_QUOTA_HUB));
    const grant = await quota.searchReserve(userId, want, Math.min(want, chunkMax)).catch(() => {
      throw new Error("search_unavailable");
    });
    if (!grant) throw new Error("search_limit");

    const words = queryVariants(q);
    const has = (col: string) => `(${words.map((_, i) => `instr(lower(${col}), ?${i + 4}) > 0`).join(" OR ")})`;
    const sql = `SELECT * FROM (
         SELECT m.seq, m.id, m.author_id, m.content, m.created_at, coalesce(${has("m.content")}, 0) AS hit,
           CASE WHEN m.attachments <> '[]' THEN (SELECT f.name FROM json_each(m.attachments) j JOIN files f ON f.key = j.value WHERE f.dur IS NULL AND ${has("f.name")} LIMIT 1) END AS file
         FROM messages m WHERE m.seq < ?1 AND m.seq >= ?2 AND m.deleted_at IS NULL AND m.call IS NULL AND m.vid IS NULL AND m.contact IS NULL
       ) WHERE hit OR file IS NOT NULL ORDER BY seq DESC LIMIT ?3`;
    const rows: { seq: number; id: string; author_id: string; content: string | null; created_at: number; hit: number; file: string | null }[] = [];
    let from = top;
    let read = 0;
    try {
      while (from > 1 && rows.length <= SEARCH_PAGE && top - from < SEARCH_SCAN) {
        const low = Math.max(1, from - SEARCH_CHUNK);
        if (read + (from - low) * SEARCH_ROW_MAX > grant.rows) break;
        const cur = this.sql.exec<(typeof rows)[number]>(sql, from, low, SEARCH_PAGE + 1 - rows.length, ...words);
        rows.push(...cur.toArray());
        read += cur.rowsRead;
        from = low;
      }
    } finally {
      // อ่านยอดใหม่หลังรอ quota (มีการค้นอื่นแทรกได้) · คืนส่วนที่ไม่ใช้
      const [d2, n2] = (this.meta("search_day") ?? "").split("|");
      this.sql.exec("INSERT INTO meta (key, value) VALUES ('search_day', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", `${day}|${(d2 === day ? Number(n2) || 0 : 0) + read}`);
      await quota.searchSettle(userId, grant, read).catch(() => {}); // คืนไม่ได้ = นับเต็มที่จอง
    }
    const hits: SearchHit[] = rows.slice(0, SEARCH_PAGE).map((r) => ({
      id: r.id,
      seq: r.seq,
      author_id: r.author_id,
      created_at: r.created_at,
      ...(r.hit && r.content ? { text: snippet(r.content, q) } : {}),
      ...(r.file ? { file: r.file } : {}),
    }));
    return { hits, next: rows.length > SEARCH_PAGE ? hits.at(-1)!.seq : from > 1 ? from : null };
  }

  // ═════════════════════ รูป ไฟล์ ลิงก์ (#room-media · issue #208 PR 2) ═════════════════════

  private mediaOpens = new Map<string, number[]>();

  /** ใหม่ก่อน · อ่านจากข้อความปัจจุบัน (ไม่มีสำเนา) · ดัชนีสร้างเมื่อห้องนี้เปิดหน้ารวมครั้งแรก — ห้องที่ไม่ใช้ไม่เสียอะไร */
  async mediaList(room: string, userId: string, kind: MediaKind, before: number | null): Promise<MediaPage> {
    if (this.room !== room) this.ensureRoom(room);
    await this.authorize(userId);
    const where = MEDIA_WHERE[kind];
    if (!where) throw new Error("invalid_kind");
    const now = Date.now();
    const recent = (this.mediaOpens.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= MEDIA_PER_MIN) throw new Error("rate_limited");
    this.mediaOpens.set(userId, [...recent, now]);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS messages_media_${kind} ON messages (seq) WHERE ${where}`);

    const cur = this.sql.exec<{ seq: number; id: string; author_id: string; content: string | null; attachments: string; created_at: number }>(
      `SELECT seq, id, author_id, content, attachments, created_at FROM messages INDEXED BY messages_media_${kind} WHERE ${where} AND seq < ? ORDER BY seq DESC LIMIT ?`,
      before ?? Number.MAX_SAFE_INTEGER,
      MEDIA_SCAN + 1,
    );
    const items: MediaItem[] = [];
    let seen = 0;
    let last = 0;
    for (const r of cur) {
      if (items.length === MEDIA_PAGE || seen === MEDIA_SCAN) return { items, next: last };
      seen++;
      last = r.seq;
      const base = { id: r.id, seq: r.seq, author_id: r.author_id, created_at: r.created_at };
      const keys = JSON.parse(r.attachments) as string[];
      if (kind === "photo") items.push({ ...base, photos: keys.filter((k) => k.startsWith("att/")) });
      else if (kind === "file") {
        const files = this.fileMetas(keys).filter((f) => !f.voice);
        if (files.length) items.push({ ...base, files });
      } else {
        const links = linksIn(r.content ?? "");
        if (links.length) items.push({ ...base, links });
      }
    }
    return { items, next: null };
  }

  // ═════════════════════ ปักหมุด + ติดดาว (#msg-pin-star · issue #208 PR 1) ═════════════════════

  /** หมุดของห้อง ปักล่าสุดก่อน · ตัวอย่างสร้างจากข้อความปัจจุบัน (ไม่เก็บสำเนา) */
  private pins(): ReplyPreview[] {
    return this.sql
      .exec<Row>("SELECT m.* FROM pins p JOIN messages m ON m.id = p.message_id WHERE m.deleted_at IS NULL ORDER BY p.at DESC, m.seq DESC")
      .toArray()
      .map((r) => replyPreview(this.toMessage(r, false, false)));
  }
  private isPinned(id: string): boolean {
    return this.sql.exec("SELECT 1 FROM pins WHERE message_id = ?", id).toArray().length > 0;
  }
  private pinsChanged() {
    this.broadcast({ t: "pins", pins: this.pins() });
  }
  /** ข้อความถูกลบ (id) หรือหายไปพร้อมบัญชี (ไม่ใส่ id) → หมุดหายด้วย */
  private dropPins(id?: string) {
    const n = id === undefined ? this.sql.exec("DELETE FROM pins WHERE message_id NOT IN (SELECT id FROM messages)").rowsWritten : this.sql.exec("DELETE FROM pins WHERE message_id = ?", id).rowsWritten;
    if (n) this.pinsChanged();
  }

  /** ปัก/เลิกปัก · สิทธิ์ (canPin) ตรวจกับ D1 ทุกครั้ง · เกิน PIN_MAX = บอก ไม่เด้งตัวเก่าออกเอง */
  async pin(room: string, userId: string, id: string, on: boolean): Promise<void> {
    if (this.room !== room) throw new Error("room_forbidden");
    const access = await this.authorize(userId);
    if (!access.canPin) throw new Error("pin_forbidden");
    this.rateLimit(userId);
    const r = typeof id === "string" ? this.row(id) : null;
    if (!r || r.deleted_at !== null) throw new Error("message_deleted");
    if (this.isPinned(id) === on) return;
    if (!on) return this.dropPins(id);
    if (r.call || r.vid !== null) throw new Error("not_pinnable");
    if (this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM pins").one().n >= PIN_MAX) throw new Error("room_pin_limit");
    this.sql.exec("INSERT INTO pins (message_id, at) VALUES (?, ?)", id, Date.now());
    this.pinsChanged();
  }

  /** ดาวของผู้ใช้ในห้องนี้ (อยู่ใน UserHub ของเจ้าของ) → ส่งหลัง hello ไม่ถ่วงการเปิดห้อง */
  private async sendStars(ws: WebSocket, userId: string, room: string) {
    const ids = await this.env.USER_HUB.get(this.env.USER_HUB.idFromName(userId)).starsIn(room).catch(() => null);
    if (ids) this.send(ws, { t: "stars", ids });
  }

  /** ตัวอย่างของข้อความที่ติดดาว (ผู้เรียกตรวจสิทธิ์ห้องแล้ว) · ลบแล้ว/ไม่มี/การ์ดสาย = ไม่คืน */
  async starPreviews(room: string, ids: string[]): Promise<(ReplyPreview & { created_at: number })[]> {
    if (this.room !== room) return [];
    return this.sql
      .exec<Row>("SELECT * FROM messages WHERE id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL AND call IS NULL", JSON.stringify(ids))
      .toArray()
      .map((r) => ({ ...replyPreview(this.toMessage(r, false, false)), created_at: r.created_at }));
  }

  // ═════════════════════ กดอีโมจิ (#msg-react · issue #207) ═════════════════════

  /** คนที่บล็อกกันกับผู้ดู (ไม่นับอีโมจิของกัน) · ห้องที่ยังไม่มีอีโมจิ = ไม่ถาม D1 */
  private async reactHidden(viewer: string): Promise<Set<string>> {
    if (!this.sql.exec("SELECT 1 FROM reactions WHERE user_id <> ? LIMIT 1", viewer).toArray().length) return new Set();
    return (await blockedMap(this.env.DB, [viewer])).get(viewer) ?? new Set();
  }

  private reactRows(ids: string[]): { message_id: string; user_id: string; emoji: string }[] {
    return this.sql.exec<{ message_id: string; user_id: string; emoji: string }>("SELECT message_id, user_id, emoji FROM reactions WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id", JSON.stringify(ids)).toArray();
  }

  private sumReactions(rows: { user_id: string; emoji: string }[], viewer: string, hidden?: Set<string>): Reactions {
    const count = new Map<string, number>();
    let me: string | undefined;
    let n = 0;
    for (const r of rows) {
      if (hidden?.has(r.user_id)) continue;
      if (r.user_id === viewer) me = r.emoji;
      count.set(r.emoji, (count.get(r.emoji) ?? 0) + 1);
      n++;
    }
    return { n, top: [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e]) => e), ...(me ? { me } : {}) };
  }

  private withReactions(list: Message[], viewer: string, hidden: Set<string>): Message[] {
    const by = new Map<string, { user_id: string; emoji: string }[]>();
    for (const r of this.reactRows(list.map((m) => m.id))) (by.get(r.message_id) ?? by.set(r.message_id, []).get(r.message_id)!).push(r);
    return by.size ? list.map((m) => (by.has(m.id) ? { ...m, reactions: this.sumReactions(by.get(m.id)!, viewer, hidden) } : m)) : list;
  }

  /**
   * กด/เปลี่ยน/เอาออก (emoji = null) · ตรวจสิทธิ์ห้องกับ D1 ทุกครั้ง · ใครส่งข้อความในห้องนี้ไม่ได้ (บล็อก/ถูกพัก/ห้องประกาศ) = กดไม่ได้ แต่เอาของตัวเองออกได้
   * ไม่แตะยังไม่อ่าน/ตัวอย่างรายการแชท · แจ้งเฉพาะเจ้าของข้อความ (รวบใน sendReactPushes)
   */
  async react(room: string, userId: string, id: string, emoji: string | null): Promise<void> {
    if (this.room !== room) throw new Error("room_forbidden");
    const access = await this.authorize(userId);
    this.rateLimit(userId);
    const r = typeof id === "string" ? this.row(id) : null;
    if (!r || r.deleted_at !== null) throw new Error("message_deleted");
    if (emoji === null) this.sql.exec("DELETE FROM reactions WHERE message_id = ? AND user_id = ?", id, userId);
    else {
      if (!access.canPost) throw new Error(access.timeoutUntil ? "timed_out" : access.kind === "channel" ? "announcements_only" : "blocked");
      if (r.call || r.vid !== null) throw new Error("not_reactable");
      if (!isOneEmoji(emoji)) throw new Error("invalid_emoji");
      const now = Date.now();
      const last = this.sql.exec<{ at: number }>("SELECT at FROM react_push WHERE message_id = ?", id).toArray()[0]?.at ?? 0;
      const notify = r.author_id === userId || !pushOn(this.env) ? null : Math.max(now + REACT_PUSH_MS, last + REACT_PUSH_GAP_MS);
      // เปลี่ยนอีโมจิ = แถวเดิม (คงลำดับ + ไม่แจ้งซ้ำถ้าแจ้งไปแล้ว)
      this.sql.exec("INSERT INTO reactions (message_id, user_id, emoji, created_at, notify_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = excluded.emoji", id, userId, emoji, now, notify);
      if (notify) await this.armAlarm();
    }
    // แต่ละคนเห็นไม่เท่ากันเมื่อมีการบล็อก + ช่อง me → ส่งแยกต่อคน
    const viewers = [...new Set(this.ctx.getWebSockets().map((ws) => (ws.deserializeAttachment() as SocketState).userId))];
    const reactors = this.reactRows([id]).map((x) => x.user_id);
    const hidden = await blockedMap(this.env.DB, reactors.length < viewers.length ? reactors : viewers);
    const rows = this.reactRows([id]); // อ่านใหม่หลัง await: คำขออื่นอาจเปลี่ยนระหว่างรอ
    for (const v of viewers) this.sendTo(v, { t: "react", id, reactions: this.sumReactions(rows, v, hidden.get(v)) });
  }

  /** ใครกดอะไร (≤ 200 · ของฉันก่อน · ไม่รวมคนที่บล็อกกัน) */
  async reactionsOf(room: string, userId: string, id: string): Promise<{ user_id: string; emoji: string }[]> {
    if (this.room !== room) throw new Error("room_forbidden");
    await this.authorize(userId);
    const hidden = await this.reactHidden(userId);
    return this.reactRows([id])
      .filter((r) => !hidden.has(r.user_id))
      .sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId))
      .slice(0, 200)
      .map(({ user_id, emoji }) => ({ user_id, emoji }));
  }

  /** อีโมจิที่ผู้ใช้กดในห้องนี้ (ส่งออกข้อมูลตาม PDPA) — ไม่มีเนื้อหาข้อความของคนอื่น */
  async exportReactions(userId: string): Promise<{ message_id: string; emoji: string; created_at: number }[]> {
    return this.sql.exec<{ message_id: string; emoji: string; created_at: number }>("SELECT message_id, emoji, created_at FROM reactions WHERE user_id = ? ORDER BY created_at LIMIT 5000", userId).toArray();
  }

  /** แจ้งเจ้าของข้อความ: หลายคนรวมเป็น 1 อันต่อข้อความ · เปิดห้องอยู่/บล็อกกัน/เข้าห้องไม่ได้แล้ว/ผู้เยาว์กับคนแปลกหน้าในห้องเซิร์ฟเวอร์ = ไม่แจ้ง */
  private async sendReactPushes(budget: number) {
    const room = this.room;
    const now = Date.now();
    const due = this.sql.exec<{ message_id: string }>("SELECT message_id FROM reactions WHERE notify_at IS NOT NULL GROUP BY message_id HAVING min(notify_at) <= ? LIMIT 5", now + 100).toArray();
    if (!room || !due.length) return;
    const here = this.present(now);
    for (const { message_id: id } of due) {
      if (budget <= 0) return;
      const rows = this.sql.exec<{ user_id: string; emoji: string }>("SELECT user_id, emoji FROM reactions WHERE message_id = ? AND notify_at IS NOT NULL ORDER BY created_at DESC LIMIT 20", id).toArray();
      this.sql.exec("UPDATE reactions SET notify_at = NULL WHERE message_id = ?", id);
      const owner = this.row(id)?.author_id;
      if (!owner || here.has(owner)) continue;
      const from = await reactionNotifiers(this.env.DB, room, owner, rows.map((r) => r.user_id), now);
      const who = rows.filter((r) => from.has(r.user_id));
      if (!who.length) continue;
      this.sql.exec("INSERT OR REPLACE INTO react_push (message_id, at) VALUES (?, ?)", id, now);
      const name = from.get(who[0].user_id)!;
      const title = await this.pushRoomTitle(room);
      budget -= await deliver(this.env, {
        users: [owner],
        room,
        title: title ?? name,
        from: { id: who[0].user_id, name, avatar: await this.pushAvatar(who[0].user_id) },
        roomName: title,
        ptype: "text",
        body: who[0].emoji,
        text: (L) => ({ body: who.length === 1 ? L.reacted.replace("{e}", who[0].emoji).replace("{name}", () => name) : L.reactedMany.replace("{n}", String(who.length - 1)).replace("{name}", () => name) }),
        url: `/c/${encodeURIComponent(room)}`,
        ttl: 86400,
        site: this.env.SITE_URL ? new URL(this.env.SITE_URL).origin : undefined,
        mid: `react-${id}`,
        roomUnread: (uid, since) => this.unreadSince(uid, since),
        noUnread: true, // ไม่นับยังไม่อ่าน: เลขบนไอคอน = ยอดค้างจริง (0 ได้)
      }, budget);
    }
  }

  private unreadSince(uid: string, since: number): number {
    return this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM messages WHERE created_at > ? AND author_id <> ? AND deleted_at IS NULL AND (call IS NULL OR coalesce(json_extract(call, '$.status'), '') <> 'answered')", since, uid).toArray()[0]?.n ?? 0;
  }

  /** จำนวนข้อความหลังเวลาที่อ่านล่าสุด (ไม่นับของตัวเอง) */
  async unreadCount(room: string, userId: string, since: number): Promise<number> {
    this.ensureRoom(room);
    await this.authorize(userId);
    const r = this.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM messages WHERE created_at > ? AND author_id <> ? AND deleted_at IS NULL AND (call IS NULL OR coalesce(json_extract(call, '$.status'), '') <> 'answered')", since, userId)
      .toArray()[0];
    return r?.n ?? 0;
  }

  private async markRead(userId: string, at = Date.now()) {
    const room = this.room;
    if (!room) return;
    await this.env.DB.prepare(
      `INSERT INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id, room) DO UPDATE SET last_read_at = excluded.last_read_at`,
    )
      .bind(userId, room, at)
      .run()
      .catch((e: { code?: string }) => {
        if (e.code !== "maintenance") throw e; // ช่วงย้าย D1: ข้าม (อ่านครั้งหน้าบันทึกใหม่)
      });
    // เลขบนไอคอน/แจ้งเตือนของห้องนี้หายทุกเครื่อง (#esport-app-badge) — hub ไม่ส่งซ้ำถ้าไม่มีค้าง
    this.ctx.waitUntil(notifyUsers(this.env, [userId], { t: "read", room, at }).catch(() => 0));
  }

  // ───────── รูปแนบสำรอง (ไม่มี R2) — ผู้เรียก (router) ตรวจสิทธิ์ห้องแล้ว ─────────

  async putBlob(room: string, key: string, type: string, data: ArrayBuffer): Promise<void> {
    this.ensureRoom(room);
    const [, kind, id] = key.split("/");
    if (`${kind}:${id}` !== room) throw new Error("invalid_attachment");
    if (data.byteLength === 0 || data.byteLength > MAX_FALLBACK_BYTES) throw new Error("file_too_large");
    this.sql.exec(
      "INSERT INTO blobs (key, type, data, size, created_at) VALUES (?, ?, ?, ?, ?)",
      key,
      type,
      data,
      data.byteLength,
      Date.now(),
    );
    await this.trackUpload(room, key);
  }

  // ───────── รูปที่อัปโหลดแล้วไม่ได้ส่ง (#photo-multi) ─────────

  /** จดว่ารูปนี้ยังไม่ถูกส่ง (รูปใน R2 = router เรียกเอง) */
  async trackUpload(room: string, key: string): Promise<void> {
    this.ensureRoom(room);
    this.sql.exec("INSERT OR IGNORE INTO uploads (key, created_at) VALUES (?, ?)", key, Date.now());
    await this.armAlarm();
  }

  /** ผู้ส่งยกเลิก/เอารูปออก: ลบเฉพาะรูปของตัวเองที่ยังไม่ถูกส่ง */
  async dropUploads(room: string, userId: string, keys: string[]): Promise<number> {
    if (this.room !== room) return 0;
    return this.removeUploads(keys.filter((k) => k.split("/")[3] === userId && this.sql.exec("SELECT 1 FROM uploads WHERE key = ? AND gone = 0", k).toArray().length > 0));
  }

  /** ปิดหน้ากลางทาง: รูปค้างเกิน 24 ชม. = ลบ (เรียกจาก alarm) */
  private async sweepUploads() {
    const now = Date.now();
    this.sql.exec("DELETE FROM uploads WHERE gone = 1 AND created_at <= ?", now - UPLOAD_TTL_MS * 7);
    await this.removeUploads(this.sql.exec<{ key: string }>("SELECT key FROM uploads WHERE gone = 0 AND created_at <= ? LIMIT 200", now - UPLOAD_TTL_MS).toArray().map((r) => r.key));
  }

  private async removeUploads(keys: string[]): Promise<number> {
    if (!keys.length) return 0;
    if (this.env.MEDIA) await this.env.MEDIA.delete(keys);
    let bytes = 0;
    for (const k of keys) {
      bytes += this.sql.exec<{ size: number }>("SELECT size FROM blobs WHERE key = ?", k).toArray()[0]?.size ?? 0;
      this.sql.exec("DELETE FROM blobs WHERE key = ?", k);
      this.sql.exec("UPDATE uploads SET gone = 1 WHERE key = ?", k);
    }
    await this.env.DB.batch([
      this.env.DB.prepare("DELETE FROM media_tokens WHERE r2_key IN (SELECT value FROM json_each(?))").bind(JSON.stringify(keys)),
      this.env.DB.prepare("UPDATE file_storage SET bytes = max(0, bytes - ?) WHERE id = 1").bind(bytes),
    ]);
    return keys.length;
  }

  // ───────── ส่งต่อ (#msg-forward) — services/forward เป็นผู้เรียก ─────────

  /**
   * อ่านข้อความต้นทางพร้อมเนื้อไฟล์ เพื่อคัดลอกเป็นไฟล์ใหม่ในห้องปลายทาง · ผู้ส่งต่อต้องอ่านห้องนี้ได้ตอนนี้
   * ข้อความที่ลบแล้ว/การ์ดสาย = ส่งต่อไม่ได้ · ไฟล์หมดอายุ = file_expired · ไม่คืนผลถอดความ
   */
  async forwardSource(room: string, userId: string, id: string): Promise<ForwardSource> {
    if (this.room !== room) throw new Error("room_forbidden");
    const access = await this.authorize(userId);
    const r = this.row(id);
    if (!r || r.deleted_at !== null) throw new Error("message_deleted");
    if (r.call || r.live || r.vid !== null) throw new Error("not_forwardable");
    const items: ForwardItem[] = [];
    for (const k of JSON.parse(r.attachments) as string[]) {
      if (k.startsWith("file/")) {
        const f = await this.getFile(k);
        if (!f) throw new Error("file_expired");
        items.push({ kind: "file", ext: f.meta.ext, name: f.meta.name, voice: f.meta.voice, data: f.data });
      } else if (k.startsWith("att/")) {
        const ext = k.split(".").pop() ?? "";
        const type = Object.keys(ATTACHMENT_MIME).find((t) => ATTACHMENT_MIME[t] === ext);
        if (!type) throw new Error("invalid_attachment");
        const obj = this.env.MEDIA ? await this.env.MEDIA.get(k) : null;
        const data = obj ? await obj.arrayBuffer() : (await this.getBlob(k))?.data;
        if (!data) throw new Error("file_expired");
        items.push({ kind: "att", ext, type, data });
      }
    }
    return {
      author: r.author_id,
      content: r.content,
      sticker_id: r.sticker_id,
      location: r.location ? (JSON.parse(String(r.location)) as GeoPoint) : null,
      contact: r.contact ? String(r.contact) : null,
      items,
      nsfw: !!access.nsfw,
    };
  }

  /** #contact-card: ข้อความคอนแทคที่ผู้ดูอ่านห้องได้ → ใครส่ง + คอนแทคของใคร (ไม่เชื่อ user id จาก client) */
  async contactOf(room: string, userId: string, id: string): Promise<{ author: string; contact: string }> {
    if (this.room !== room) throw new Error("room_forbidden");
    await this.authorize(userId);
    const r = this.row(id);
    if (!r || r.deleted_at !== null || !r.contact) throw new Error("contact_not_found");
    return { author: r.author_id, contact: String(r.contact) };
  }

  /** nonce เดิมของผู้ส่ง = ข้อความที่ส่งไปแล้ว (ส่งต่อซ้ำไม่สร้างข้อความ/ไฟล์ใหม่) */
  async messageByNonce(userId: string, nonce: string): Promise<Message | null> {
    const r = this.sql.exec<Row>("SELECT * FROM messages WHERE author_id = ? AND nonce = ?", userId, nonce).toArray()[0];
    return r ? this.toMessage(r) : null;
  }

  /** ล้างสำเนาที่คัดลอกแล้วแต่ส่งไม่สำเร็จ (ยังไม่มีข้อความอ้างถึง) · คืนขนาดให้ผู้เรียกคืนตัวนับพื้นที่ */
  async discardCopies(room: string, userId: string, keys: string[]): Promise<{ blobBytes: number; fileBytes: number; files: number }> {
    if (this.room !== room) return { blobBytes: 0, fileBytes: 0, files: 0 };
    const out = { blobBytes: 0, fileBytes: 0, files: 0 };
    for (const k of keys) {
      if (k.split("/")[3] !== userId) continue;
      if (this.sql.exec("SELECT 1 FROM messages WHERE attachments LIKE ?", `%${k}%`).toArray().length) continue;
      this.sql.exec("DELETE FROM uploads WHERE key = ?", k);
      const b = this.sql.exec<{ size: number }>("SELECT size FROM blobs WHERE key = ?", k).toArray()[0];
      if (b) {
        this.sql.exec("DELETE FROM blobs WHERE key = ?", k);
        out.blobBytes += b.size;
      }
      const f = this.sql.exec<{ size: number; gone: number }>("SELECT size, gone FROM files WHERE key = ?", k).toArray()[0];
      if (f) {
        this.sql.exec("DELETE FROM file_chunks WHERE key = ?", k);
        this.sql.exec("DELETE FROM files WHERE key = ?", k);
        if (!f.gone) {
          out.fileBytes += f.size;
          out.files++;
        }
      }
    }
    return out;
  }

  async getBlob(key: string): Promise<{ type: string; data: ArrayBuffer } | null> {
    const r = this.sql.exec<{ type: string; data: ArrayBuffer }>("SELECT type, data FROM blobs WHERE key = ?", key).toArray()[0];
    return r ? { type: r.type, data: r.data } : null;
  }

  // ───────── ไฟล์ทั่วไป (#esport-files) — เก็บเป็น chunk ≤ 1 MB (ค่าใน DO SQLite ≤ 2 MB) · ผู้เรียก (router) ตรวจสิทธิ์+ชนิดไฟล์แล้ว ─────────

  async putFile(room: string, key: string, meta: { author: string; name: string; ext: string; ttlMs: number; voice?: { dur: number; wave: string } }, data: ArrayBuffer): Promise<FileMeta> {
    this.ensureRoom(room);
    const [, kind, id, author] = key.split("/");
    if (`${kind}:${id}` !== room || author !== meta.author) throw new Error("invalid_attachment");
    const CHUNK = 1024 * 1024;
    const n = Math.ceil(data.byteLength / CHUNK);
    for (let i = 0; i < n; i++) this.sql.exec("INSERT INTO file_chunks (key, idx, data) VALUES (?, ?, ?)", key, i, data.slice(i * CHUNK, (i + 1) * CHUNK));
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO files (key, author, name, ext, size, chunks, created_at, expires_at, dur, wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      key, meta.author, meta.name, meta.ext, data.byteLength, n, now, now + meta.ttlMs, meta.voice?.dur ?? null, meta.voice?.wave ?? null,
    );
    await this.scheduleFlush(); // ใช้ alarm เดิมเก็บกวาดไฟล์หมดอายุ
    return this.fileMetas([key])[0];
  }

  /** ข้อมูลไฟล์ + เนื้อไฟล์ (null = ไม่มี/หมดอายุ/ถูกลบ) */
  async getFile(key: string): Promise<{ meta: FileMeta; author: string; data: ArrayBuffer } | null> {
    const f = this.sql.exec<{ author: string; chunks: number; gone: number; expires_at: number }>("SELECT author, chunks, gone, expires_at FROM files WHERE key = ?", key).toArray()[0];
    if (!f || f.gone) return null;
    if (f.expires_at <= Date.now()) {
      await this.dropFiles([key]);
      return null;
    }
    const parts = this.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM file_chunks WHERE key = ? ORDER BY idx", key).toArray().map((r) => new Uint8Array(r.data));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return { meta: this.fileMetas([key])[0], author: f.author, data: out.buffer };
  }

  private fileMetas(keys: string[]): FileMeta[] {
    const now = Date.now();
    return keys
      .filter((k) => k.startsWith("file/"))
      .map((k) => this.sql.exec<{ key: string; name: string; ext: string; size: number; expires_at: number; gone: number; dur: number | null; wave: string | null }>("SELECT key, name, ext, size, expires_at, gone, dur, wave FROM files WHERE key = ?", k).toArray()[0])
      .filter(Boolean)
      .map((f) => ({
        key: f.key,
        name: f.name,
        ext: f.ext,
        size: f.size,
        expires_at: f.expires_at,
        gone: f.gone === 1 || f.expires_at <= now,
        ...(f.dur ? { voice: { dur: f.dur, wave: f.wave ?? "" } } : {}),
      }));
  }

  /** ลบเนื้อไฟล์ (คงชื่อ/ขนาดไว้ให้การ์ดบอกว่าหมดอายุ) + ลดตัวนับพื้นที่ทั้งบัญชี */
  private async dropFiles(keys: string[]) {
    let bytes = 0;
    let n = 0;
    for (const k of keys) {
      const f = this.sql.exec<{ size: number; gone: number }>("SELECT size, gone FROM files WHERE key = ?", k).toArray()[0];
      if (!f || f.gone) continue;
      this.sql.exec("DELETE FROM file_chunks WHERE key = ?", k);
      this.sql.exec("DELETE FROM transcripts WHERE key = ?", k); // ผลถอดความลบพร้อมคลิป
      this.sql.exec("UPDATE files SET gone = 1 WHERE key = ?", k);
      bytes += f.size;
      n++;
    }
    if (n) await this.env.DB.prepare("UPDATE file_storage SET bytes = max(0, bytes - ?), files = max(0, files - ?) WHERE id = 1").bind(bytes, n).run();
  }

  /** เก็บกวาดไฟล์หมดอายุ (เรียกจาก alarm) */
  private async expireFiles() {
    const keys = this.sql.exec<{ key: string }>("SELECT key FROM files WHERE gone = 0 AND expires_at <= ? LIMIT 200", Date.now()).toArray().map((r) => r.key);
    if (keys.length) await this.dropFiles(keys);
  }

  /** ข้อความของผู้ใช้ในห้องนี้ (ส่งออกข้อมูลตาม PDPA · ผู้เรียกตรวจสิทธิ์แล้ว) */
  async exportAuthor(userId: string): Promise<{ id: string; content: string | null; reply_to: string | null; attachments: string; files: (FileMeta & { download: string | null })[]; sticker_id: string | null; location: string | null; call: ExportCall | null; video_sent: boolean | null; forwarded: boolean; contact: string | null; live: { start: number; end: number | null } | null; created_at: number; edited_at: number | null; deleted_at: number | null }[]> {
    return this.sql
      .exec<Row>("SELECT * FROM messages WHERE author_id = ? ORDER BY seq LIMIT 5000", userId)
      .toArray()
      .map((r) => ({
        id: r.id,
        content: r.content,
        reply_to: r.reply_to, // id ข้อความที่ตอบกลับ (ไม่ใส่เนื้อหาของคนอื่น)
        attachments: r.attachments,
        // ไฟล์ของเรา (#esport-files): ชื่อ/ขนาด/อายุ + ลิงก์ดาวน์โหลด (ล็อกอินแล้วเปิดได้จนหมดอายุ)
        files: this.fileMetas(JSON.parse(r.attachments) as string[]).map((f) => ({ ...f, download: f.gone ? null : withBase(`/api/files/${f.key}`) })),
        sticker_id: r.sticker_id,
        location: r.location ? String(r.location) : null,
        // การ์ดสาย (#call-history-legal): ชนิด · สถานะ · ความยาว (วินาที) · กลุ่ม — ไม่ส่ง cid (รหัสภายใน)
        call: r.call ? exportCall(JSON.parse(String(r.call)) as CallCard | StoredLog) : null,
        video_sent: r.vid === null ? null : r.vid === 1, // #chat-video-p2p: บรรทัดบันทึกการส่งวิดีโอ (ไม่มีไฟล์/ชื่อไฟล์)
        forwarded: !!r.forwarded,
        contact: r.contact ? String(r.contact) : null,
        // #live-location: แชร์ตำแหน่งสด = เวลาเริ่ม/จบเท่านั้น (พิกัดไม่ได้เก็บไว้)
        live: liveExport(r),
        created_at: r.created_at,
        edited_at: r.edited_at,
        deleted_at: r.deleted_at,
      }));
  }

  /** ผู้เขียน/คนกดอีโมจิทั้งหมดในห้อง (ใช้บันทึกประวัติห้องก่อนลบห้อง/เซิร์ฟเวอร์ → PDPA ตามลบได้) */
  async authors(): Promise<string[]> {
    return this.sql.exec<{ a: string }>("SELECT author_id AS a FROM messages UNION SELECT user_id FROM reactions LIMIT 10000").toArray().map((r) => r.a);
  }

  /** ลบข้อความทั้งหมดของผู้ใช้ (ลบบัญชี) + ตัด socket */
  // ═════════════════════ แปลข้อความ (#esport-translate) ═════════════════════
  private gameNames: string[] | null = null;

  /**
   * แปลข้อความเป็นภาษา UI ของผู้อ่าน — ตรวจสิทธิ์อ่านห้องกับ D1 ทุกครั้ง · cache ต่อ (ข้อความ, ภาษา) ในห้องนี้ (คนอ่านหลายคน = แปลครั้งเดียว)
   * auto = แปลอัตโนมัติ (หยุดเมื่อโควตาวันนี้ ≥ 80%) · กดแปลเองได้จนโควตาหมด
   */
  async translateMessage(room: string, userId: string, messageId: string, uiLocale: string, auto: boolean): Promise<{ text: string; source: string; cached: boolean; fast?: boolean }> {
    this.ensureRoom(room);
    await this.authorize(userId);
    const r = this.row(messageId);
    if (!r || r.deleted_at !== null || !r.content) throw new Error("message_unavailable");
    const target = UI_TO_LANG[uiLocale] ?? "en";
    const source = detectLang(r.content);
    if (source === target || source === "unknown") return { text: r.content, source, cached: true };
    // คำแปลจากโมเดลรุ่นเก่า = แปลใหม่เมื่อมีคนกด/เห็น (ไม่ไล่แปลย้อนหลัง) · แปลใหม่ไม่ได้ตอนนี้ = ใช้ของเดิมไปก่อน
    const main = engineOf(this.env);
    const old = this.sql.exec<{ text: string; source: string; model: string | null }>("SELECT text, source, model FROM translations WHERE message_id = ? AND lang = ?", messageId, target).toArray()[0];
    const model = old?.model ?? "m2m100";
    if (old && !old.text && model === `${main}x`) throw new Error("translate_unsure"); // ตัวแปลรุ่นนี้ลองแล้วไม่ผ่านตัวตรวจ ไม่เปลืองโควตาซ้ำ
    const keep = old?.text && { text: old.text, source: old.source, cached: true, fast: main !== "m2m100" && model !== main };
    if (keep && (model === main || model === `m2m100:${main}!`)) return keep;
    if (r.content.length > MAX_CHARS) throw new Error("too_long_to_translate");
    const db = this.env.DB;
    const usage = await aiUsageToday(db);
    if (keep && usage.neurons >= usage.limit * LLM_STOP_RATIO) return keep;
    if (usage.neurons >= usage.limit) throw new Error("translate_quota");
    if (auto && usage.neurons >= usage.limit * AUTO_STOP_RATIO) throw new Error("auto_paused");
    const day = usage.day;
    const mine = await db.prepare("SELECT n FROM translate_user_daily WHERE day = ? AND user_id = ?").bind(day, userId).first<{ n: number }>();
    if (keep && (mine?.n ?? 0) >= USER_DAILY_LIMIT) return keep;
    if ((mine?.n ?? 0) >= USER_DAILY_LIMIT) throw new Error("translate_user_limit");
    if (!this.gameNames) this.gameNames = (await db.prepare("SELECT name FROM games WHERE id LIKE 'g-%'").all<{ name: string }>()).results.map((g) => g.name.replace(/\s*\(.*\)$/, ""));
    const p = protect(r.content, this.gameNames);
    const count = (neurons: number) =>
      db.batch([
        db.prepare("INSERT INTO ai_usage_daily (day, neurons, requests) VALUES (?, ?, 1) ON CONFLICT (day) DO UPDATE SET neurons = neurons + excluded.neurons, requests = requests + 1").bind(day, neurons),
        db.prepare("INSERT INTO translate_user_daily (day, user_id, n) VALUES (?, ?, 1) ON CONFLICT (day, user_id) DO UPDATE SET n = n + 1").bind(day, userId),
      ]);
    /** ระหว่างรอโมเดล ข้อความถูกแก้/ลบ = ไม่เก็บคำแปลของข้อความเก่า */
    const save = (out: string, by: string) => {
      const cur = this.row(messageId);
      if (!cur || cur.deleted_at !== null) throw new Error("message_unavailable");
      if (cur.content === r.content)
        this.sql.exec("INSERT OR REPLACE INTO translations (message_id, lang, text, source, created_at, model) VALUES (?, ?, ?, ?, ?, ?)", messageId, target, out, source, Date.now(), by);
    };
    const t = await translateText(this.env, p.text, source, target, usage.neurons / usage.limit).catch(async (e: unknown) => {
      if (e instanceof TranslateRejected) {
        await count(e.neurons); // ไม่แสดง แต่โควตาใช้ไปแล้ว
        if (!keep) save("", `${main}x`);
      }
      if (keep) return null;
      throw e;
    });
    if (!t) return keep as Exclude<typeof keep, "" | undefined>;
    // ตัวกรองคำหยาบ/ลิงก์ดำ ใช้กับคำแปลด้วย
    const text = await this.screen(restore(t.text, p.slots), true).catch(() => restore(t.text, p.slots).replace(/https?:\/\/\S+/g, "***"));
    await count(t.neurons);
    save(text, t.rejected ? `m2m100:${main}!` : t.engine);
    return { text, source, cached: false, fast: t.fast };
  }

  /**
   * ถอดเสียงเป็นข้อความ (#esport-voice-transcribe-on): กดเองเท่านั้น · ถอดครั้งเดียวต่อคลิป ทุกคนในห้องใช้ผลร่วม
   * โควตา: ถอดเสียง ≤ 40% ของ Workers AI ฟรีต่อวัน (เก็บที่เหลือให้แปลภาษา) + ≤ 10 นาทีเสียง/คน/วัน · ผ่านตัวกรองคำเดิม
   * ผู้เรียก (Worker) ตรวจสิทธิ์ห้อง + สิทธิ์รับไฟล์ (ผู้เยาว์/คนแปลกหน้า) แล้ว
   * redo (#stt-spoken-lang) = เจ้าของเสียงเลือกภาษาแล้วถอดใหม่ แทนของเดิมให้ทุกคนในห้อง · นับโควตาเดิม · ≤ STT_REDO_MAX ครั้ง/คลิป
   */
  async transcribeFile(
    room: string,
    userId: string,
    key: string,
    redo?: { lang: string; replace?: boolean },
  ): Promise<{ text: string; cached: boolean; edited: boolean; lang?: string | null; /** คำดิบ (มีเมื่อปรับโดย AI และเจ้าของยังไม่แก้) */ raw?: string | null; was?: { lang: string | null; orig: string; prev: string | null } }> {
    this.ensureRoom(room);
    const saved = () => this.sql.exec<{ text: string; orig: string | null; edited_at: number | null; lang: string | null; raw: string | null; redo: number }>("SELECT text, orig, edited_at, lang, raw, coalesce(redo, 0) AS redo FROM transcripts WHERE key = ?", key).toArray()[0];
    const asCached = (h: NonNullable<ReturnType<typeof saved>>) => ({ text: h.text, cached: true, edited: !!h.edited_at, lang: h.lang, raw: h.edited_at ? null : h.raw });
    const hit = saved();
    if (hit && (!redo || redo.lang === hit.lang)) return asCached(hit);
    const f = await this.getFile(key);
    if (!f || !f.meta.voice) throw new Error("file_expired");
    if (redo) {
      if (f.author !== userId) throw new Error("not_voice_owner");
      if (!hit) throw new Error("transcript_missing");
      if (hit.edited_at && !redo.replace) throw new Error("transcript_edited"); // คำที่เจ้าของแก้เอง ห้ามทับโดยไม่ถาม
      if (hit.redo >= STT_REDO_MAX) throw new Error("transcribe_redo_limit");
    }
    const seconds = Math.ceil(f.meta.voice.dur / 1000);
    const db = this.env.DB;
    const usage = await aiUsageToday(db);
    const stt = (await db.prepare("SELECT stt_neurons AS n FROM ai_usage_daily WHERE day = ?").bind(usage.day).first<{ n: number }>())?.n ?? 0;
    const refine = this.env.STT_REFINE === "1" && this.env.AI_MOCK !== "1";
    let cost = sttTurboNeurons(seconds); // #room-stt-turbo: คิดตามตัวแพงกว่าเสมอ (ตกไปตัวเดิมก็ไม่เกิน)
    if (usage.neurons + cost > usage.limit || stt + cost > usage.limit * STT_SHARE) throw new Error("transcribe_quota");
    // เกลาเฉพาะเมื่อโควตาถอดเสียง (40%) ยังเหลือพอ · ไม่พอ = ถอดอย่างเดียว
    const mayRefine = refine && usage.neurons + cost + REFINE_RESERVE <= usage.limit && stt + cost + REFINE_RESERVE <= usage.limit * STT_SHARE;
    const mine = (await db.prepare("SELECT seconds FROM stt_user_daily WHERE day = ? AND user_id = ?").bind(usage.day, userId).first<{ seconds: number }>())?.seconds ?? 0;
    if (mine + seconds > STT_USER_SECONDS) throw new Error("transcribe_user_limit");
    // #stt-spoken-lang: ภาษาที่คนอัด "พูด" ไม่ใช่ภาษาเมนู (services/speech-lang)
    const lang = redo ? redo.lang : await spokenLang(db, f.author, this.typedBy(f.author));
    // #stt-correct: คำที่ถูกแก้บ่อยของภาษานี้ (จากคู่ที่แอดมินตรวจแล้ว) ช่วยโมเดลสะกดชื่อ/ศัพท์เฉพาะ
    const vocab = await vocabFor(db, lang);
    const hints = this.env.STT_ROOM_HINTS === "1" ? joinHints([...(await this.roomNames(room, f.author)), ...(ROOM_WORDS[lang === "zh-Hans" ? "zh" : lang] ?? []), ...vocab]) : vocab.join(", ");
    // นับครั้งก่อนถอด (กดซ้อนกันก็ไม่เกินเพดาน) · ล้ม = คืน
    if (redo && !this.sql.exec("UPDATE transcripts SET redo = coalesce(redo, 0) + 1 WHERE key = ? AND coalesce(redo, 0) < ? RETURNING redo", key, STT_REDO_MAX).toArray().length) throw new Error("transcribe_redo_limit");
    const undo = () => redo && this.sql.exec("UPDATE transcripts SET redo = max(0, coalesce(redo, 0) - 1) WHERE key = ?", key);
    let raw: string;
    try {
      raw = await runWhisper(this.env, f.data, { lang, prompt: hints || undefined, strict: true });
      if (this.env.STT_ROOM_HINTS === "1" && isHintEcho(raw, hints)) raw = "";
    } catch (e) {
      undo();
      throw e;
    }
    const shown = (s: string) => (s.trim() ? this.screen(s.trim().slice(0, 4000), true).catch(() => s.replace(/https?:\/\/\S+/g, "***")) : "");
    let fixed: string | null = null;
    if (mayRefine && raw.trim() && this.env.AI) {
      const r = await refineTranscript(this.env.AI.run.bind(this.env.AI) as unknown as AiRun, raw.trim(), lang === "zh-Hans" ? "zh" : lang, hints);
      cost += r.neurons;
      fixed = r.text;
    }
    const machine = await shown(raw);
    const text = fixed ? await shown(fixed) : machine;
    const rawKept = text !== machine ? machine : null;
    await db.batch([
      db.prepare("INSERT INTO ai_usage_daily (day, neurons, requests, stt_neurons) VALUES (?1, ?2, 1, ?2) ON CONFLICT (day) DO UPDATE SET neurons = neurons + ?2, requests = requests + 1, stt_neurons = stt_neurons + ?2").bind(usage.day, cost),
      db.prepare("INSERT INTO stt_user_daily (day, user_id, seconds) VALUES (?, ?, ?) ON CONFLICT (day, user_id) DO UPDATE SET seconds = seconds + excluded.seconds").bind(usage.day, userId, seconds),
    ]);
    // ระหว่างรอโมเดล: คลิปถูกลบ = ไม่เก็บ · คนอื่นถอด/ถอดใหม่ไปแล้ว = ใช้ของที่มี · เจ้าของเพิ่งแก้คำ = ห้ามทับ
    if (this.sql.exec<{ gone: number }>("SELECT gone FROM files WHERE key = ?", key).toArray()[0]?.gone !== 0) throw new Error("file_expired");
    const now = saved();
    if (!redo && now) return asCached(now);
    if (redo && (!now || (now.edited_at && now.edited_at !== hit!.edited_at))) throw new Error("transcript_edited");
    if (redo) {
      this.sql.exec("UPDATE transcripts SET text = ?, created_at = ?, orig = NULL, edited_at = NULL, lang = ?, raw = ? WHERE key = ?", text, Date.now(), lang, rawKept, key);
      this.broadcast({ t: "transcript", key }); // แค่บอกให้โหลดใหม่ (ไม่ส่งคำถอด: บางคนในห้องอาจไม่มีสิทธิ์รับไฟล์ของคนนี้)
    } else this.sql.exec("INSERT INTO transcripts (key, text, created_at, orig, edited_at, lang, raw) VALUES (?, ?, ?, NULL, NULL, ?, ?)", key, text, Date.now(), lang, rawKept);
    return { text, cached: false, edited: false, lang, raw: rawKept, ...(redo ? { was: { lang: now!.lang, orig: now!.orig ?? now!.text, prev: now!.orig != null ? now!.text : null } } : {}) };
  }

  /** #stt-room-accuracy: ชื่อที่แสดงของคนในห้องนี้ (≤ 12) — คนในแชท/กลุ่ม หรือคนที่คุยล่าสุดในห้องของเซิร์ฟเวอร์ · เจ้าของเสียงอยู่ท้าย (มักพูดชื่อคนอื่น) */
  private async roomNames(room: string, author: string): Promise<string[]> {
    const [kind, id] = room.split(":");
    const ids = kind === "dm"
      ? (await this.env.DB.prepare("SELECT user_id FROM dm_members WHERE thread_id = ? ORDER BY joined_at LIMIT 12").bind(id).all<{ user_id: string }>()).results.map((r) => r.user_id)
      : this.sql.exec<{ a: string }>("SELECT author_id AS a FROM (SELECT author_id, seq FROM messages WHERE deleted_at IS NULL ORDER BY seq DESC LIMIT 300) GROUP BY author_id ORDER BY max(seq) DESC LIMIT 12").toArray().map((r) => r.a);
    if (!ids.length) return [];
    const rows = (await this.env.DB.prepare(`SELECT id, coalesce(display_name, username) AS name FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string; name: string | null }>()).results;
    return rows.filter((r) => r.name).sort((a, b) => Number(a.id === author) - Number(b.id === author)).map((r) => r.name!);
  }

  /** #stt-spoken-lang: ข้อความล่าสุดที่คนนี้พิมพ์เองในห้องนี้ (ใหม่สุดก่อน · ดูแค่ 300 ข้อความท้ายห้อง) · ไม่นับที่ส่งต่อ/ลบ */
  private typedBy(userId: string): string[] {
    return this.sql
      .exec<{ content: string }>(
        "SELECT content FROM (SELECT seq, author_id, content, deleted_at, forwarded FROM messages ORDER BY seq DESC LIMIT 300) WHERE author_id = ? AND content IS NOT NULL AND content <> '' AND deleted_at IS NULL AND forwarded IS NULL ORDER BY seq DESC LIMIT 20",
        userId,
      )
      .toArray()
      .map((r) => r.content);
  }

  /**
   * #stt-correct: เจ้าของข้อความเสียงแก้คำถอด (ต้องถอดก่อน · คนอื่นแก้ไม่ได้) · ผ่านตัวกรองคำเดิม
   * คืนคำถอดเดิมของเครื่อง (orig) + ภาษา ให้ Worker ใช้เก็บคู่ (เฉพาะผู้ที่ยินยอม)
   */
  async correctTranscript(room: string, userId: string, key: string, text: string): Promise<{ text: string; orig: string; prev: string | null; lang: string | null; durMs: number; changed: boolean; edited: boolean }> {
    this.ensureRoom(room);
    const f = this.sql.exec<{ author: string; gone: number; dur: number | null }>("SELECT author, gone, dur FROM files WHERE key = ?", key).toArray()[0];
    if (!f || f.gone || f.dur == null) throw new Error("file_expired");
    if (f.author !== userId) throw new Error("not_voice_owner");
    const t = this.sql.exec<{ text: string; orig: string | null; lang: string | null }>("SELECT text, orig, lang FROM transcripts WHERE key = ?", key).toArray()[0];
    if (!t) throw new Error("transcript_missing");
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 4000);
    if (!clean) throw new Error("invalid_text");
    const fixed = await this.screen(clean, true);
    const orig = t.orig ?? t.text;
    const edited = fixed !== orig; // ต่างจากที่เครื่องถอด = เป็นคู่ที่มีประโยชน์ · แก้กลับเท่าเดิม = ไม่ใช่คำแก้
    const changed = fixed !== t.text;
    if (changed) this.sql.exec("UPDATE transcripts SET text = ?, orig = ?, edited_at = ? WHERE key = ?", fixed, edited ? orig : null, edited ? Date.now() : null, key);
    // prev = คำที่แก้ไว้ก่อนรอบนี้ (null = ยังไม่เคยแก้) · ใช้ปรับตัวนับอัตราแก้ (#stt-correct-rate)
    return { text: fixed, orig, prev: t.orig != null ? t.text : null, lang: t.lang, durMs: f.dur, changed, edited };
  }

  /** #stt-correct: ไฟล์เสียงของเจ้าของ (Worker เรียกเฉพาะเมื่อผู้ใช้ยินยอมเก็บคู่แล้ว) */
  async voiceAudio(room: string, userId: string, key: string): Promise<{ data: ArrayBuffer; mime: string } | null> {
    this.ensureRoom(room);
    const f = await this.getFile(key);
    if (!f || !f.meta.voice || f.author !== userId) return null;
    const ext = f.meta.ext.toLowerCase();
    const mime = ext === "webm" ? "audio/webm" : ext === "ogg" ? "audio/ogg" : ext === "mp3" ? "audio/mpeg" : ext === "wav" ? "audio/wav" : ext === "aac" ? "audio/aac" : "audio/mp4";
    return { data: f.data, mime };
  }

  async purgeAuthor(userId: string): Promise<number> {
    const n = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM messages WHERE author_id = ?", userId).toArray()[0]?.n ?? 0;
    this.sql.exec("DELETE FROM translations WHERE message_id IN (SELECT id FROM messages WHERE author_id = ?)", userId);
    this.liveEnd(() => true);
    this.sql.exec("DELETE FROM reactions WHERE user_id = ?1 OR message_id IN (SELECT id FROM messages WHERE author_id = ?1)", userId);
    this.sql.exec("DELETE FROM react_push WHERE message_id IN (SELECT id FROM messages WHERE author_id = ?)", userId);
    this.sql.exec("DELETE FROM messages WHERE author_id = ?", userId);
    this.dropPins();
    await this.dropFiles(this.sql.exec<{ key: string }>("SELECT key FROM files WHERE author = ? AND gone = 0", userId).toArray().map((f) => f.key));
    const mine = `att/%/%/${userId}/%`;
    const photos = this.sql.exec<{ n: number | null }>("SELECT sum(size) AS n FROM blobs WHERE key LIKE ?", mine).one().n ?? 0;
    this.sql.exec("DELETE FROM blobs WHERE key LIKE ?", mine);
    if (photos) await this.env.DB.prepare("UPDATE file_storage SET bytes = max(0, bytes - ?) WHERE id = 1").bind(photos).run(); // คืนพื้นที่ (เดิมไม่คืน)
    this.sql.exec("DELETE FROM uploads WHERE key LIKE ?", mine);
    await this.clearPreviewIf((p) => p.author === userId);
    await this.disconnect(userId);
    return n;
  }

  /** ตัด socket ของ userId (null = ทุกคน) — เรียกหลังเตะ/ออก/บล็อก/ลบห้อง */
  async disconnect(userId: string | null): Promise<number> {
    const sockets = userId ? this.ctx.getWebSockets(userId) : this.ctx.getWebSockets();
    for (const ws of sockets) {
      try {
        ws.close(4003, "access_revoked");
      } catch {
        // ข้าม
      }
    }
    if (sockets.length) this.broadcast({ t: "presence", online: this.online() });
    this.liveEnd(() => true); // #live-location: บล็อก/ตัดสิทธิ์ = หยุดแชร์ทั้งสองทาง
    // ถูกเตะ/บล็อก/ถอนยินยอม → ตัดสายทันที + ออกจากห้องเสียง
    if (userId) this.dropUserFromCalls(userId, "revoked");
    else {
      this.endCall("room_closed");
      this.sql.exec("DELETE FROM voice");
    }
    return sockets.length;
  }

  // ═════════════════════ โทร 1:1 (DM) ═════════════════════

  private getCall(): ActiveCall | null {
    const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").toArray()[0];
    if (!r) return null;
    const c = JSON.parse(r.value) as ActiveCall;
    if (c.state === "ringing" && Date.now() > Math.max(c.at + RING_TIMEOUT_MS, c.answering ? c.answering + ANSWER_MS + 10_000 : 0)) {
      this.sql.exec("DELETE FROM meta WHERE key = 'call'");
      this.missedCall(c, "no_answer");
      this.ctx.waitUntil(notifyUsers(this.env, [c.callee], { t: "call", action: "end", room: this.room ?? "", callId: c.id, reason: "timeout" }));
      // #call-push-fcm: หมดเวลา 45 วิ = แจ้งทุกเครื่องให้หยุดดัง (แทนแจ้งเตือนสายเข้าด้วย "สายที่ไม่ได้รับ")
      this.sql.exec("DELETE FROM push_outbox WHERE kind = 'call'");
      if (c.pushed) this.ctx.waitUntil(this.queuePush("call_end", c.caller, c.callee, `missed|${c.id}|timeout`));
      return null;
    }
    return c;
  }

  /** endReason (#call-push-fcm): เหตุผลใน call_end เมื่อวางสายที่ยังดัง (declined = คนรับกดปฏิเสธ · ค่าเริ่มต้น ended) */
  private setCall(c: ActiveCall | null, endReason: "declined" | "ended" = "ended") {
    const prev = c ? null : this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call'").toArray()[0];
    if (c) this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('call', ?)", JSON.stringify(c));
    else this.sql.exec("DELETE FROM meta WHERE key = 'call'");
    // #call-bg-keep: สายจบ = เลิกรอต่อกลับของคู่สาย (ยกเว้นยังอยู่ในห้องเสียง)
    if (prev) {
      const was = JSON.parse(prev.value) as ActiveCall;
      const g = this.graces();
      let changed = false;
      for (const uid of [was.caller, was.callee]) {
        if (uid in g && !this.inVoice(uid)) {
          delete g[uid];
          changed = true;
        }
      }
      if (changed) this.setGraces(g);
    }
    // สายเรียกเข้าหน้าอื่น: รับ/จบ = ลบแถว (ไม่รอให้หมดอายุ)
    const done = c && c.state === "active" ? c : prev ? (JSON.parse(prev.value) as ActiveCall) : null;
    if (done) this.ctx.waitUntil(this.env.DB.prepare("DELETE FROM call_invites WHERE callee_id = ? AND room = ?").bind(done.callee, this.room ?? "").run().catch(() => {}));
    // หยุดเสียงเรียกทุกหน้า/ทุกเครื่องของคนรับ (รับแล้ว/วาง/หมดเวลา) — #esport-realtime
    // push สายเข้าที่ค้างบนจอล็อก → แทนที่ (รับแล้ว ✅ / ไม่ได้รับ 📵) ให้หยุดค้าง
    const wasRinging = c ? c.state === "active" && !!c.pushed && Date.now() - c.at < 5_000 : prev && JSON.parse(prev.value).state === "ringing";
    const ringed = (c ?? (prev ? (JSON.parse(prev.value) as ActiveCall) : null)) as ActiveCall | null;
    // ไม่ดังแล้ว (รับ/ปฏิเสธ/วาง/หมดเวลา) = หยุด push สายเข้าที่รอส่งซ้ำ
    if (!c || c.state !== "ringing") this.sql.exec("DELETE FROM push_outbox WHERE kind = 'call'");
    if (wasRinging && ringed?.pushed) this.ctx.waitUntil(this.queuePush("call_end", ringed.caller, ringed.callee, `${c ? "answered" : "missed"}|${ringed.id}|${c ? "answered" : endReason}|${ringed.video ? "video" : "voice"}`));
    if (done && (!c || (prev && JSON.parse(prev.value).state === "ringing") || c.state === "active")) {
      this.ctx.waitUntil(notifyUsers(this.env, [done.callee], { t: "call", action: "end", room: this.room ?? "", callId: done.id, reason: c ? "answered" : "ended" }));
    }
  }

  /** การ์ด "สายที่ไม่ได้รับ" ในแชททั้งสองฝั่ง (ผู้เขียน = คนโทร · มีปุ่มโทรกลับ) */
  private missedCall(c: ActiveCall, status: CallCard["status"]) {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO messages (id, author_id, content, attachments, call, created_at) VALUES (?, ?, NULL, '[]', ?, ?)",
      id,
      c.caller,
      JSON.stringify({ status, video: c.video } satisfies CallCard),
      now,
    );
    this.broadcast({ t: "message", message: this.toMessage(this.row(id)!) });
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_message_at', ?)", String(now));
    this.setLastPreview({ id, author: c.caller, text: c.video ? "📹" : "📞" });
    // สายที่ไม่ได้รับนับเป็นยังไม่อ่าน + รายการแชทอีกฝั่งอัปเดต
    this.ctx.waitUntil(this.notifyChat(c.caller, now, c.video ? "📹" : "📞").catch(() => {}));
    this.ctx.waitUntil(this.scheduleFlush());
  }

  /**
   * #call-history: การ์ด "สายที่คุยจบ" 1 ใบต่อสาย (ผู้เขียน = คนโทร/คนเริ่มสายกลุ่ม) · ความยาวคิดที่ server
   * ไม่นับยังไม่อ่าน ไม่ส่ง push ไม่แตะตัวอย่าง/เวลาในรายการแชท (ต่างจากสายไม่ได้รับ) · ส่งเฉพาะหน้าที่บอก cl=1
   */
  private callLog(cid: string, author: string, from: number, to: number, video: boolean, group = false) {
    if (this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_logged'").toArray()[0]?.value === cid) return; // กันซ้ำ
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('call_logged', ?)", cid);
    const id = crypto.randomUUID();
    const dur = Math.max(0, Math.floor((to - from) / 1000));
    this.sql.exec(
      "INSERT INTO messages (id, author_id, content, attachments, call, created_at) VALUES (?, ?, NULL, '[]', ?, ?)",
      id,
      author,
      JSON.stringify({ status: "answered", video, dur, ...(group ? { group: true } : {}), cid } satisfies StoredLog),
      Date.now(),
    );
    this.broadcast({ t: "message", message: this.toMessage(this.row(id)!) }, undefined, true);
  }

  /** สายที่รับแล้วจบ: เวลาจบ = ตอนนี้ หรือตอนที่คู่สายเริ่มหลุด (ยังอยู่ในช่วงรอ 30 วิ) ถ้าเร็วกว่า */
  private talkEnd(c: ActiveCall, now = Date.now()): number {
    const g = this.graces();
    return Math.min(now, ...[c.caller, c.callee].filter((u) => u in g).map((u) => g[u] - CALL_GRACE_MS));
  }

  private sendTo(userId: string, msg: ServerMsg) {
    for (const ws of this.ctx.getWebSockets(userId)) this.send(ws, msg);
  }

  /** จำสายที่เพิ่งจบไว้ 60 วิ ให้รายงานไบต์รอบสุดท้ายได้ (ภายในเพดาน) */
  private rememberEnded(c: ActiveCall) {
    if (c.state !== "active") return;
    this.sql.exec(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('call_last', ?)",
      JSON.stringify({ id: c.id, caller: c.caller, callee: c.callee, video: c.video, relay: c.relay, activeAt: c.at, endedAt: Date.now() }),
    );
  }

  /**
   * #call-mb-health: ตัวเลขท้ายสาย 1 ครั้ง/ฝั่ง/สาย · ต้องเป็นคู่สายของสายล่าสุดที่จบใน 10 นาที · ความยาวสายใช้เวลาของ DO
   * เก็บใน D1 ไม่มี user id · เขียนไม่ได้ (D1 อ่านอย่างเดียว) = ข้ามเงียบ ๆ
   */
  private async saveCallMb(userId: string, m: Record<string, unknown>) {
    const raw = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_last'").toArray()[0]?.value;
    if (!raw || typeof m.callId !== "string") return;
    const last = JSON.parse(raw) as { id?: string; caller: string; callee: string; relay?: boolean; activeAt: number; endedAt: number; mb?: string[] };
    if (last.id !== m.callId || (last.caller !== userId && last.callee !== userId)) return;
    if (Date.now() - last.endedAt > 10 * 60_000 || last.mb?.includes(userId)) return;
    const rep = parseMbReport(m);
    const row = rep && mbRow(rep, last.endedAt - last.activeAt, !!last.relay);
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('call_last', ?)", JSON.stringify({ ...last, mb: [...(last.mb ?? []), userId] }));
    if (!row) return;
    const day = thaiDay(last.endedAt);
    await this.env.DB.prepare(
      `INSERT OR IGNORE INTO call_mb_stats (call_key, side, day, dur_s, mb_min, mode, net, route, video, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(await callKey(last.id), last.caller === userId ? "caller" : "callee", day, row.dur_s, row.mb_min, row.mode, row.net, row.route, row.video, thaiMidnight(last.endedAt))
      .run()
      .catch(() => {});
  }

  /** at = เวลาที่การคุยจบจริง (เช่นตอนเริ่มหลุด) · ไม่ส่ง = ตอนนี้/ตอนเริ่มหลุดของคู่สายที่ยังรอต่อกลับ */
  private endCall(reason: string, at?: number) {
    const c = this.getCall();
    if (!c) return;
    const end = at ?? this.talkEnd(c);
    this.rememberEnded(c);
    this.setCall(null);
    if (c.state === "ringing") this.missedCall(c, "no_answer");
    else this.callLog(c.id, c.caller, c.at, end, c.video);
    const m: ServerMsg = { t: "call", action: "end", callId: c.id, reason };
    this.sendTo(c.caller, m);
    this.sendTo(c.callee, m);
  }

  // ───────── #call-bg-keep: หลุดชั่วคราวระหว่างสาย (จอดับ/สลับแอป/เปลี่ยนเน็ต) ─────────

  private graces(): Record<string, number> {
    const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_grace'").toArray()[0];
    return r ? (JSON.parse(r.value) as Record<string, number>) : {};
  }

  private setGraces(g: Record<string, number>) {
    if (Object.keys(g).length) this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('call_grace', ?)", JSON.stringify(g));
    else this.sql.exec("DELETE FROM meta WHERE key = 'call_grace'");
  }

  private inVoice(userId: string): boolean {
    return this.sql.exec("SELECT 1 FROM voice WHERE user_id = ?", userId).toArray().length > 0;
  }

  /** socket สุดท้ายของคนนี้ปิด: อยู่ในสายที่รับแล้ว/ห้องเสียง = รอต่อกลับ (อีกฝั่งเห็น "กำลังเชื่อมต่อใหม่") · นอกนั้น = เหมือนเดิม */
  private async graceOrDrop(userId: string) {
    const c = this.getCall();
    const inCall = !!c && c.state === "active" && (c.caller === userId || c.callee === userId);
    const voice = this.inVoice(userId);
    if (!inCall && !voice) return this.dropUserFromCalls(userId, "disconnected");
    // ยังเรียกอยู่ (ไม่ใช่สายที่รับแล้ว) = กติกาเดิม: คนโทรหลุด = จบ · คนรับหลุด = เรียกต่อ
    if (!inCall && c?.state === "ringing" && c.caller === userId) this.endCall("disconnected");
    const g = this.graces();
    g[userId] = Date.now() + CALL_GRACE_MS;
    this.setGraces(g);
    if (inCall) this.sendTo(c.caller === userId ? c.callee : c.caller, { t: "call", action: "away", callId: c.id, from: userId });
    if (voice) this.broadcast({ t: "voice", state: this.voiceState() });
    await this.armAlarm();
  }

  /**
   * ต่อกลับเข้าห้อง: อยู่ในช่วงรอ = สายเดิมต่อ (บอกอีกฝั่ง back) · สายจบระหว่างหลุด (อีกฝั่งวาง/หมดเวลารอ) = บอก end
   * คืน true ถ้าคนนี้อยู่ในช่วงรอ (ส่งสถานะห้องเสียงให้เสมอ)
   */
  private resumeFromGrace(ws: WebSocket, userId: string, hold?: string | null, voice?: boolean): boolean {
    const g = this.graces();
    const had = userId in g;
    const awayAt = had ? g[userId] - CALL_GRACE_MS : Date.now();
    if (had) {
      delete g[userId];
      this.setGraces(g);
    }
    const c = this.getCall();
    if (c && c.state === "active" && (c.caller === userId || c.callee === userId)) {
      // #call-ghost-resume: อยู่ในช่วงรอ (ไม่มี socket อื่นของคนนี้) แต่หน้าที่ต่อเข้ามาไม่ได้ถือสายนี้ (แอปถูกฆ่าแล้วเปิดใหม่) =
      // สายเดิมไม่มีใครถือแล้ว → จบทันที (อีกฝั่งได้ end · โทรใหม่ไม่ติด busy) · ไม่อยู่ในช่วงรอ = อีกแท็บถือสายอยู่ ไม่แตะ
      if (had && hold !== undefined && hold !== c.id) this.endCall("disconnected", awayAt);
      else if (had) this.sendTo(c.caller === userId ? c.callee : c.caller, { t: "call", action: "back", callId: c.id, from: userId });
      // #call-record: หลุดแล้วต่อกลับ = บอกสถานะบันทึกจริง (หน้าอัดรอคำนี้ก่อนอัดต่อ) · เคยขอในสายนี้เท่านั้น
      if (c.recAsks && this.getCall()?.id === c.id) this.send(ws, { t: "call", action: "rec", callId: c.id, ...(c.rec?.on ? { op: "on", by: c.rec.by } : { op: "off" }) });
    } else {
      const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'call_last'").toArray()[0];
      const last = r ? (JSON.parse(r.value) as { id: string; caller: string; callee: string; endedAt: number }) : null;
      // หน้าที่ยังคิดว่าอยู่ในสายนี้ปิดสายตาม (callId ไม่ตรงสายที่หน้าเปิดอยู่ = หน้าไม่สนใจ)
      if (last && (last.caller === userId || last.callee === userId) && Date.now() - last.endedAt < 10 * 60_000) {
        this.send(ws, { t: "call", action: "end", callId: last.id, reason: "ended" });
      }
    }
    if (had && this.inVoice(userId)) {
      // หน้าใหม่ไม่ได้อยู่ในห้องเสียง = ออกจากห้องเสียงเดิมทันที (ไม่ค้างเป็นผีในรายชื่อ)
      if (voice === false) this.leaveVoiceRow(userId);
      else this.broadcast({ t: "voice", state: this.voiceState() });
    }
    return had;
  }

  /** หมดเวลารอต่อกลับ = ออกจากสาย/ห้องเสียง (ถ้ายังไม่มี socket ที่มีชีวิต) */
  private expireGraces(now = Date.now()): boolean {
    const g = this.graces();
    const due = Object.keys(g).filter((uid) => g[uid] <= now + 50);
    if (!due.length) return false;
    const awayAt = Object.fromEntries(due.map((uid) => [uid, g[uid] - CALL_GRACE_MS]));
    for (const uid of due) delete g[uid];
    this.setGraces(g);
    const online = this.online(undefined, true);
    for (const uid of due) if (!online.includes(uid)) this.dropUserFromCalls(uid, "disconnected", awayAt[uid]);
    return true;
  }

  /** at = เวลาที่เริ่มหลุด (หมดเวลารอต่อกลับ) → ความยาวสายไม่รวมช่วงรอ */
  private dropUserFromCalls(userId: string, reason: string, at?: number) {
    const c = this.getCall();
    // คนรับที่ยังไม่รับสายปิดแอป = สายยังเรียกต่อ (รอ push/เปิดแอปใหม่) · ยกเว้นถูกถอนสิทธิ์
    const ringingCallee = c?.state === "ringing" && c.callee === userId && reason === "disconnected";
    if (c && (c.caller === userId || c.callee === userId) && !ringingCallee) this.endCall(reason, at);
    if (this.inVoice(userId)) this.leaveVoiceRow(userId, at);
  }

  private leaveVoiceRow(userId: string, at?: number) {
    this.rememberVoiceLeft(userId);
    this.sql.exec("DELETE FROM voice WHERE user_id = ?", userId);
    this.broadcast({ t: "voice", state: this.voiceState() });
    this.groupCallMaybeEnded(at);
  }

  /**
   * ผู้รับ event รายการแชท: DM/กลุ่ม = สมาชิกทุกคน (ไม่รวมคนที่บล็อกกับผู้ส่ง) · ห้องเซิร์ฟเวอร์ = คนที่ปักห้องไว้ในรายการแชท
   * ไม่รวมผู้ส่ง · คนที่เปิดห้องนี้อยู่ได้ข้อความทาง WebSocket ห้องแล้ว แต่หน้าอื่น/แท็บอื่นของเขาต้องรู้ด้วย → ส่งทุกคน (≤ MAX_FANOUT)
   */
  private async notifyChat(author: string, at: number, preview: string, content: string | null = null) {
    const room = this.room;
    if (!room) return;
    const [kind, id] = room.split(":");
    const rows =
      kind === "dm"
        ? await this.env.DB.prepare(
            `SELECT d.user_id AS id FROM dm_members d WHERE d.thread_id = ?1 AND d.user_id <> ?2
               AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = d.user_id AND b.blocked_id = ?2) OR (b.blocker_id = ?2 AND b.blocked_id = d.user_id))`,
          )
            .bind(id, author)
            .all<{ id: string }>()
        : await this.env.DB.prepare("SELECT user_id AS id FROM room_follows WHERE room = ?1 AND user_id <> ?2 LIMIT 200").bind(room, author).all<{ id: string }>();
    // ห้องเซิร์ฟเวอร์: คนที่ถูก @แท็ก (เข้าห้องได้ · ไม่บล็อก · ผู้เยาว์ไม่โดนคนแปลกหน้าแท็ก) ได้ event + นับเลขบนไอคอน
    const mentioned = kind === "channel" ? new Set(await messageRecipients(this.env.DB, room, author, content)) : new Set<string>();
    const ids = [...new Set([...rows.results.map((r) => r.id), ...mentioned])];
    if (!ids.length) return;
    // ห้องที่ปิดเสียง = ไม่นับเลข (ยังเห็นข้อความใหม่ในรายการ)
    const muted = new Set(
      (
        await this.env.DB.prepare(`SELECT user_id FROM chat_mutes WHERE room = ? AND (until IS NULL OR until > ?) AND user_id IN (${ids.map(() => "?").join(",")})`)
          .bind(room, Date.now(), ...ids)
          .all<{ user_id: string }>()
      ).results.map((r) => r.user_id),
    );
    const a = await this.env.DB.prepare("SELECT coalesce(display_name, username) AS name FROM profiles WHERE id = ?").bind(author).first<{ name: string | null }>();
    const seen = await notifyUsersEach(this.env, ids, (uid) => ({
      t: "chat",
      room,
      at,
      preview: preview || null,
      author,
      authorName: a?.name ?? null,
      mine: false,
      count: !muted.has(uid) && (kind === "dm" || mentioned.has(uid)),
    }));
    // จำคนที่เห็นแอปอยู่หน้าอื่น ~15 วิ → push รอบนี้ข้ามคนนั้น (แอปเล่นเสียงสั้นแทน · #arena-call-push)
    const now = Date.now();
    const prev = JSON.parse(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'hub_seen'").toArray()[0]?.value ?? "{}") as Record<string, number>;
    const next: Record<string, number> = {};
    for (const [u, t] of Object.entries(prev)) if (t > now) next[u] = t;
    for (const [u, n] of seen) {
      if (n > 0) next[u] = now + HUB_VISIBLE_MS;
      else delete next[u];
    }
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('hub_seen', ?)", JSON.stringify(next));
    // DM 1:1: อีกฝ่ายเปิดแอปอยู่ = "ถึงแล้ว" ทันที (ติ๊กสองอันสีเทา · #arena-wa-mode ข้อ 2)
    if (kind === "dm" && ids.length === 1 && (seen.get(ids[0]) ?? 0) > 0) this.broadcast({ t: "delivered", user_id: ids[0], at });
  }

  /**
   * #typing-status: บอกรายการแชทของสมาชิก DM/กลุ่ม (ผ่าน UserHub แบบไม่เก็บ event) ว่ามีคนกำลังพิมพ์/อัดเสียง
   * - เฉพาะห้อง dm: (ห้องเซิร์ฟเวอร์ไม่ส่ง = ประหยัดโควตา DO) · ต่อคนไม่เกิน 1 ครั้ง/TYPING_HUB_MS
   * - ผู้รับ = สมาชิกที่ไม่บล็อกกับผู้พิมพ์ (จำไว้ในหน่วยความจำ 60 วิ) · คนที่เปิดห้องนี้อยู่ได้ทาง WebSocket ห้องแล้ว ข้าม
   */
  private typingSent = new Map<string, number>();
  private typingPeers = new Map<string, { ids: string[]; name: string | null; until: number }>();
  private async typingToHubs(userId: string, kind?: "voice") {
    const room = this.room;
    if (!room?.startsWith("dm:") || !this.env.USER_HUB) return;
    const now = Date.now();
    const key = `${userId}:${kind ?? "text"}`;
    if (now - (this.typingSent.get(key) ?? 0) < TYPING_HUB_MS) return;
    this.typingSent.set(key, now);
    let peers = this.typingPeers.get(userId);
    if (!peers || peers.until < now) {
      const rows = await this.env.DB.prepare(
        `SELECT d.user_id AS id FROM dm_members d WHERE d.thread_id = ?1 AND d.user_id <> ?2
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = d.user_id AND b.blocked_id = ?2) OR (b.blocker_id = ?2 AND b.blocked_id = d.user_id))
         LIMIT ${MAX_FANOUT}`,
      )
        .bind(room.slice(3), userId)
        .all<{ id: string }>();
      const a = await this.env.DB.prepare("SELECT coalesce(display_name, username) AS name FROM profiles WHERE id = ?").bind(userId).first<{ name: string | null }>();
      peers = { ids: rows.results.map((r) => r.id), name: a?.name ?? null, until: now + 60_000 };
      this.typingPeers.set(userId, peers);
    }
    const here = new Set(this.ctx.getWebSockets().map((w) => (w.deserializeAttachment() as SocketState | null)?.userId));
    const ids = peers.ids.filter((id) => !here.has(id));
    if (ids.length) await pulseUsers(this.env, ids, { t: "typing", room, user: userId, name: peers.name, ...(kind ? { kind } : {}) });
  }

  /** คู่สนทนาของ DM 1:1 (null = ไม่ใช่ DM 1:1) */
  private async dmPeer(userId: string): Promise<string | null> {
    const room = this.room;
    if (!room?.startsWith("dm:")) return null;
    const id = room.slice(3);
    const r = await this.env.DB.prepare(
      `SELECT t.is_group, (SELECT user_id FROM dm_members WHERE thread_id = t.id AND user_id <> ? LIMIT 1) AS peer
       FROM dm_threads t WHERE t.id = ?`,
    )
      .bind(userId, id)
      .first<{ is_group: number; peer: string | null }>();
    return r && r.is_group === 0 ? r.peer : null;
  }

  /**
   * สิทธิ์โทร = สิทธิ์ส่ง DM ตอนนี้ (teen-by-default เดียวกับ DM):
   * ห้องเข้าได้ + บัญชี active + ไม่บล็อก + canDm (เซิร์ฟเวอร์เดียวกัน หรือผู้ใหญ่ทั้งคู่ที่เปิดรับคนแปลกหน้า) · อีกฝ่ายต้อง active
   */
  private async callAllowed(from: string, to: string): Promise<boolean> {
    const access = await roomAccess(this.env.DB, from, this.room ?? "").catch(() => null);
    if (!access?.canPost) return false;
    if (!(await isActive(this.env.DB, from)) || !(await isActive(this.env.DB, to))) return false;
    return canDm(this.env.DB, from, to, Date.now());
  }

  /** ปฏิเสธสายจากจอสายเข้าหน้าอื่น (ไม่ได้เปิดห้อง) — Worker ตรวจ session + สิทธิ์ห้องแล้ว */
  async declineCall(room: string, userId: string, callId: string): Promise<boolean> {
    this.ensureRoom(room);
    const c = this.getCall();
    if (!c || c.id !== callId || c.callee !== userId || c.state !== "ringing") return false;
    this.setCall(null, "declined");
    this.missedCall(c, "declined");
    this.sendTo(c.caller, { t: "call", action: "decline", callId: c.id, from: userId });
    return true;
  }

  private async onCall(ws: WebSocket, userId: string, msg: Extract<ClientMsg, { t: "call" }>) {
    const fail = (code: string) => this.send(ws, { t: "error", code });
    if (msg.action === "invite") {
      const peer = await this.dmPeer(userId);
      if (!peer) return fail("call_not_dm");
      if (!(await this.callAllowed(userId, peer))) return fail("call_not_allowed");
      if (this.getCall()) return fail("call_busy");
      if (typeof msg.callId !== "string" || msg.callId.length > 64) return fail("bad_call");
      // ผู้เยาว์ในสาย → ต้องผ่าน TURN เสมอ · ไม่มี TURN = โทรไม่ได้ (ห้ามตกกลับเป็น P2P)
      const relay = await callNeedsRelay(this.env.DB, userId, peer, Date.now());
      if (relay && !relayAvailable(this.env)) return fail("relay_unavailable");
      // relay นับเข้างบ Realtime/TURN · ถึงเพดานวันนี้ = เหลือเสียง
      const video = !!msg.video && !(relay && (await isVideoCapped(this.env)));
      await this.vidEnd(this.getVid(), false, "call"); // สายมาก่อนการส่งวิดีโอ
      const now = Date.now();
      this.setCall({ id: msg.callId, caller: userId, callee: peer, video, relay, state: "ringing", at: now });
      this.sendTo(userId, { t: "call", action: "limits", callId: msg.callId, relay, video });
      // คู่สายเปิดห้องนี้อยู่และหน้าแสดงอยู่ → เด้งทันที · ไม่อยู่/จอดับ → push สายเข้า (ซ้ำทุก 5 วิ) + หน้าอื่นในแอปเด้ง (call_invites)
      // socket ที่หน้าซ่อนยังได้ invite ด้วย (กลับมาเปิดจอจะเห็นทันที) แต่ไม่ถือว่า "อยู่" (#arena-call-push)
      const here = this.present(now).has(peer);
      for (const ws of this.ctx.getWebSockets(peer)) {
        if (!this.alive(ws, ws.deserializeAttachment() as SocketState, now)) continue;
        this.send(ws, { t: "call", action: "invite", callId: msg.callId, from: userId, video });
        this.send(ws, { t: "call", action: "limits", callId: msg.callId, relay, video });
      }
      let push = false;
      if (!here) {
        await this.env.DB.prepare(
          `INSERT INTO call_invites (callee_id, room, caller_id, call_id, video, expires_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (callee_id, room) DO UPDATE SET caller_id = excluded.caller_id, call_id = excluded.call_id, video = excluded.video, expires_at = excluded.expires_at`,
        )
          .bind(peer, this.room, userId, msg.callId, video ? 1 : 0, now + RING_TIMEOUT_MS)
          .run()
          .catch(() => {});
        // ช่วงย้าย D1 (อ่านอย่างเดียว) เขียนไม่ได้ = ข้ามแถบสายเข้าหน้าอื่น แต่สาย/push ยังทำงาน
      }
      // สายเข้าวิ่งตรงถึงทุกหน้า/ทุกแท็บของคนรับผ่าน UserHub (#esport-realtime) — คืนจำนวนแท็บที่ "เห็นอยู่"
      // #avatar-all-pages: รูปผู้โทรบนจอสายเข้า = avatarSql (letter = null) · บล็อกกันทางใดทางหนึ่ง = ไม่ส่งรูป
      const caller = await this.env.DB.prepare(
        `SELECT coalesce(p.display_name, p.username) AS name,
           CASE WHEN EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?2 AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?2)) THEN NULL ELSE ${avatarSql("p")} END AS avatar
         FROM profiles p WHERE p.id = ?1`,
      )
        .bind(userId, peer)
        .first<{ name: string | null; avatar: string | null }>();
      const hubs = await notifyUsers(this.env, [peer], { t: "call", action: "ring", room: this.room!, callId: msg.callId, from: userId, name: caller?.name ?? null, avatar: caller?.avatar ?? null, video, group: false });
      // ไม่มีหน้าไหนของคนรับแสดงอยู่ (จอดับ/ปิดแอป/อยู่แอปอื่น) → push สายเข้า (web + FCM)
      // #call-push-always (ac5 Kelvin 20 ธ.ค. 23:51): มีหน้าแชทเปิดอยู่ (เช่น แท็บค้างในคอม) → ยังส่ง FCM ไปทุกเครื่อง Android เสมอ (web push ไม่ส่ง · หน้านั้นเด้งเองแล้ว)
      // รับที่ไหนก่อน = call_end (callId เดิม) ให้เครื่องอื่นหยุดดัง (pushed = true)
      const open = here || hubs > 0;
      push = pushOn(this.env) && (await hasPushDevice(this.env.DB, peer, { web: !open && !!pushKeys(this.env), fcm: !!fcmAccount(this.env) }));
      if (push) {
        await this.queuePush("call", userId, peer, `${video ? "video" : "audio"}|${msg.callId}|${now}`);
        const cur = this.getCall();
        if (cur) this.setCall({ ...cur, pushed: true });
      }
      // #push-skip-reason: บันทึกผลการตัดสินใจ push ต่อคนรับ (ไม่เปลี่ยนพฤติกรรมการส่ง) · queued = รอผลรอบแรกใน sendPushes
      // #call-push-always: มีหน้าเปิด + มีเครื่อง Android = queued → sent (here/hubs บอกว่ามีหน้าเปิดอยู่กี่หน้า) · ไม่มีเครื่อง Android = skip-open-page เหมือนเดิม
      await recordCallPush(this.env.DB, peer, msg.callId, { result: push ? "queued" : open ? "skip-open-page" : "skip-no-device", here, hubs }, now);
      this.sendTo(userId, { t: "call", action: "ringing", callId: msg.callId, here: here || hubs > 0, push });
      return;
    }
    const c = this.getCall();
    if (!c || c.id !== msg.callId || (c.caller !== userId && c.callee !== userId)) return fail("no_call");
    const other = c.caller === userId ? c.callee : c.caller;
    if (msg.action === "accept" || msg.action === "answering") {
      const soon = msg.action === "answering";
      if (userId !== c.callee || c.state !== "ringing") return soon ? undefined : fail("no_call");
      const allowed = await this.callAllowed(userId, other);
      // ระหว่างตรวจสิทธิ์ (D1) อีกฝั่งวาง/หมดเวลา/รับจากเครื่องอื่นไปแล้ว = ห้ามฟื้นสาย
      const now = this.getCall();
      if (now?.id !== c.id || now.state !== "ringing") return soon ? undefined : fail("no_call");
      if (!allowed) {
        this.endCall("not_allowed");
        return;
      }
      if (soon) {
        if (now.answering) return;
        this.sql.exec("DELETE FROM push_outbox WHERE kind = 'call'"); // กดรับแล้ว = ไม่ส่งสายเข้าซ้ำ
        this.setCall({ ...now, answering: Date.now() });
        this.sendTo(other, { t: "call", action: "answering", callId: c.id, from: userId });
        return;
      }
      this.setCall({ ...now, state: "active", at: Date.now() });
      this.sendTo(other, { t: "call", action: "accept", callId: c.id, from: userId });
      this.send(ws, { t: "call", action: "accepted", callId: c.id });
      return;
    }
    if (msg.action === "rec") return this.recordOp(c, userId, other, msg.op);
    if (msg.action === "decline" || msg.action === "hangup") {
      const end = this.talkEnd(c);
      this.rememberEnded(c);
      this.setCall(null);
      // ยังไม่ได้รับสาย: คนโทรวาง/หมดเวลา = ไม่มีผู้รับ · คนรับกดปฏิเสธ = ปฏิเสธ · รับแล้ว = การ์ดสายที่คุยจบ (#call-history)
      if (c.state === "ringing") this.missedCall(c, msg.action === "decline" ? "declined" : "no_answer");
      else this.callLog(c.id, c.caller, c.at, end, c.video);
      this.sendTo(other, { t: "call", action: msg.action, callId: c.id, from: userId });
      return;
    }
    if (msg.action === "signal") {
      if (c.state !== "active") return; // ยังไม่รับสาย/ยังไม่ผ่านการตรวจสิทธิ์ตอนรับ = ไม่ส่ง SDP/ICE ต่อ
      // ส่งต่อเฉพาะช่องที่รู้จัก (#esport-call-quality เพิ่ม view) — ไม่ส่งต่อข้อมูลอื่นที่ client แนบมา
      const raw = (msg.data ?? {}) as CallSignal;
      const data: CallSignal = {};
      if (raw.sdp) data.sdp = raw.sdp;
      if (raw.candidate !== undefined) data.candidate = raw.candidate;
      if (raw.view === "on" || raw.view === "off") data.view = raw.view;
      if (raw.cam === "on" || raw.cam === "off") data.cam = raw.cam;
      if (raw.bg === "on" || raw.bg === "off") data.bg = raw.bg;
      if (!data.sdp && data.candidate === undefined && !data.view && !data.cam && !data.bg) return;
      // โทรเสียงแล้วเปิดกล้อง/แชร์จอกลางสาย (#esport-call-cam-share): SDP ใหม่มี m=video → อัปเกรดเป็นสายวิดีโอ
      // ถ้ายังไม่ถึงเพดานงบวันนี้ · ถึงแล้ว = ยังปิด m=video เหมือนเดิม (relay/ผู้เยาว์ ยังบังคับ TURN ตามเดิม)
      // (สายผู้ใหญ่ก็ตั้ง video=true เพื่อให้มิเตอร์ข้อมูลนับเพดานบิตเรตของวิดีโอ)
      if (!c.video && data.sdp?.sdp && /^m=video [1-9]/m.test(String(data.sdp.sdp)) && !(c.relay && (await isVideoCapped(this.env)))) {
        c.video = true;
        this.setCall({ ...c, video: true });
      }
      if (c.relay) {
        // บังคับฝั่ง server: client ที่ถูกแก้ส่ง host/srflx มาก็ถูกทิ้ง
        if (data.candidate?.candidate && !isRelayCandidate(data.candidate.candidate)) return;
        if (data.sdp?.sdp) data.sdp = { type: data.sdp.type, sdp: sanitizeRelaySdp(String(data.sdp.sdp), { noVideo: !c.video }) };
      }
      this.sendTo(other, { t: "call", action: "signal", callId: c.id, from: userId, data });
    }
  }

  /**
   * #call-record (issue #280): คนอัดขอ → อีกฝั่งอนุญาตในสายนั้น → เริ่มได้ · เสียงไม่ผ่านที่นี่ ส่งต่อแค่สถานะ
   * เซิร์ฟเวอร์ตัดสินเอง: สวิตช์ปิด / ไม่ใช่ผู้ใหญ่ทั้งคู่ (เกณฑ์เดียวกับ relay · ไม่รู้วันเกิด = ไม่ได้) / ขอเกินจำนวน = "no" คำเดียวกันหมด (ไม่เผยอายุ)
   */
  private async recordOp(c: ActiveCall, userId: string, other: string, op: RecOp) {
    if (c.state !== "active") return;
    const say = (to: string, o: RecState, by?: string) => this.sendTo(to, { t: "call", action: "rec", callId: c.id, op: o, ...(by ? { by } : {}) });
    const waiting = (x: ActiveCall) => !!x.rec && !x.rec.on && Date.now() - x.rec.at < REC_ASK_MS + 2000;
    /** ตรวจ D1 แล้วอ่านสถานะใหม่ (ระหว่างรอ สายอาจจบ/ถูกยกเลิก) */
    const adults = async () => {
      const ok = this.env.CALL_RECORD_ENABLED === "1" && !(await callNeedsRelay(this.env.DB, c.caller, c.callee, Date.now()));
      const now = this.getCall();
      return { ok, now: now?.id === c.id && now.state === "active" ? now : null };
    };
    if (op === "ask") {
      const { ok, now } = await adults();
      if (!now || now.rec?.on || waiting(now)) return;
      if (!ok || (now.recAsks ?? 0) >= REC_ASKS_MAX) return say(userId, "no");
      this.setCall({ ...now, rec: { by: userId, at: Date.now(), on: false }, recAsks: (now.recAsks ?? 0) + 1 });
      return say(other, "ask");
    }
    const r = c.rec;
    if (!r) return op === "stop" ? say(userId, "off") : undefined;
    if (op === "seen") return userId !== r.by && !r.on ? say(other, "seen") : undefined;
    if (op === "allow") {
      if (userId === r.by || r.on) return;
      const { ok, now } = await adults();
      if (!now?.rec || now.rec.on || now.rec.by !== r.by || now.rec.at !== r.at) return;
      const yes = ok && waiting(now);
      this.setCall({ ...now, rec: yes ? { ...now.rec, on: true } : null });
      if (!yes) say(r.by, "deny");
      for (const x of [userId, r.by]) say(x, yes ? "on" : "off", yes ? r.by : undefined);
      return;
    }
    if (op === "deny") {
      if (userId === r.by || r.on) return;
      this.setCall({ ...c, rec: null });
      return say(r.by, "deny");
    }
    if (op === "stop") {
      this.setCall({ ...c, rec: null });
      for (const x of [userId, other]) say(x, "off");
    }
  }

  // ═════════════════════ #live-location: แชร์ตำแหน่งสด (DM 1:1 · issue #284) ═════════════════════

  /** ok = แชร์ได้ตอนนี้ · age_required = ตัวเองยังไม่บอกวันเกิด · no = ไม่ได้ (ไม่บอกเหตุ) · D1 ล่ม = throw (ไม่ตัดการแชร์เพราะเหตุนี้) */
  private async liveAllowed(userId: string): Promise<"ok" | "age_required" | "no"> {
    if (this.env.LIVE_LOCATION_ENABLED !== "1") return "no";
    const access = await roomAccess(this.env.DB, userId, this.room ?? "");
    const peer = access?.canPost ? await this.dmPeer(userId) : null;
    if (!peer || !(await isActive(this.env.DB, peer)) || !(await areFriends(this.env.DB, userId, peer))) return "no";
    const now = Date.now();
    if (await isMinorForCalls(this.env.DB, userId, now)) {
      const me = await this.env.DB.prepare("SELECT birth_date FROM profiles WHERE id = ?").bind(userId).first<{ birth_date: string | null }>();
      return me?.birth_date ? "no" : "age_required";
    }
    return (await isMinorForCalls(this.env.DB, peer, now)) ? "no" : "ok";
  }

  private liveRows(): LiveRow[] {
    return this.sql.exec<LiveRow>("SELECT * FROM live").toArray();
  }
  private livePoint(r: LiveRow, now = Date.now()): LivePoint {
    return { id: r.id, p: JSON.parse(r.p) as GeoPoint, age: Math.max(0, now - r.at), left: r.until - now, ...(r.dest ? { dest: JSON.parse(r.dest) as { lat: number; lng: number } } : {}) };
  }
  private sendLive(id: string) {
    const r = this.liveRows().find((x) => x.id === id);
    if (r) this.broadcast({ t: "live", live: this.livePoint(r) });
  }

  /** จบการแชร์: ลบพิกัดจริง → การ์ดเหลือแค่เวลา → บอกทุกหน้าในห้อง + แถบของคนแชร์ */
  private liveEnd(pick: (r: LiveRow) => boolean, arrived = false): number {
    const now = Date.now();
    const rows = this.liveRows().filter(pick);
    for (const r of rows) {
      this.sql.exec("DELETE FROM live WHERE id = ?", r.id);
      this.sql.exec("UPDATE messages SET live = ? WHERE id = ?", JSON.stringify({ until: r.until, end: Math.min(now, r.until), ...(arrived ? { arr: true } : {}) } satisfies StoredLive), r.id);
      const m = this.row(r.id);
      if (m) this.broadcast({ t: "update", message: this.toMessage(m) });
      if (this.env.USER_HUB) this.ctx.waitUntil(hubOf(this.env, r.user_id).liveClear(r.id).catch(() => {}));
    }
    return rows.length;
  }
  private liveExpire(now = Date.now()): number {
    return this.liveEnd((r) => r.until <= now);
  }

  /** ตอนเปิดห้อง: หมดเวลาแล้ว/ไม่มีสิทธิ์แล้ว = จบก่อน ไม่ส่งพิกัด */
  private async livePoints(viewer: string): Promise<LivePoint[]> {
    this.liveExpire();
    if (!this.liveRows().length) return [];
    const ok = await this.liveAllowed(viewer).catch(() => null);
    if (ok === null) return [];
    if (ok !== "ok") this.liveEnd(() => true);
    this.liveExpire();
    return this.liveRows().map((r) => this.livePoint(r));
  }

  /** เริ่มแชร์ (services/live ตรวจรูปแบบแล้ว) · 1 คนแชร์ได้ทีละชุด — UserHub ของคนแชร์เป็นคนจอง */
  async liveStart(room: string, userId: string, input: { minutes: number; p: GeoPoint; dest?: { lat: number; lng: number } | null; nonce: string }): Promise<{ id: string; left: number; name: string }> {
    this.ensureRoom(room);
    await this.authorize(userId);
    const ok = await this.liveAllowed(userId);
    if (ok !== "ok") throw new Error(ok === "age_required" ? "age_required" : "live_unavailable");
    if (!(LIVE_MINUTES as readonly number[]).includes(input.minutes)) throw new Error("invalid_live");
    const p = cleanLocation(input.p);
    const d = input.dest ? cleanLocation({ ...input.dest, acc: 1 }) : null;
    this.liveExpire();
    const peer = await this.dmPeer(userId);
    const who = await this.env.DB.prepare("SELECT coalesce(display_name, username) AS name FROM profiles WHERE id = ?").bind(peer).first<{ name: string | null }>();
    const name = who?.name ?? "";
    // กดซ้ำ/เน็ตส่งซ้ำ = ชุดเดิม
    const dup = this.sql.exec<Row>("SELECT * FROM messages WHERE author_id = ? AND nonce = ?", userId, input.nonce).toArray()[0];
    if (dup) {
      const r = this.liveRows().find((x) => x.id === dup.id);
      if (!r) throw new Error("live_ended");
      return { id: r.id, left: r.until - Date.now(), name };
    }
    const id = crypto.randomUUID();
    const until = Date.now() + input.minutes * 60_000;
    const hub = hubOf(this.env, userId);
    if (!(await hub.liveSet({ id, uid: userId, room, name, until }))) throw new Error("live_busy");
    this.liveEnd((r) => r.user_id === userId); // เผื่อแถวเก่าที่ hub ไม่รู้จัก
    try {
      await this.sendMessage(room, userId, { nonce: input.nonce }, { live: { id, until, p, dest: d ? { lat: d.lat, lng: d.lng } : null } });
      // นาฬิกาหมดเวลา (alarm) ตั้งใน sendMessage → armAlarm อ่านแถว live แล้ว
    } catch (e) {
      await hub.liveClear(id).catch(() => {});
      throw e;
    }
    return { id, left: until - Date.now(), name };
  }

  /** จุดใหม่ · false = จบแล้ว (เครื่องคนแชร์ต้องเลิกส่ง) · ตรวจสิทธิ์ใหม่ทุกครั้ง */
  async liveUpdate(room: string, userId: string, id: string, raw: unknown): Promise<boolean> {
    if (this.room !== room) return false;
    this.liveExpire();
    const mine = () => this.liveRows().find((r) => r.id === id && r.user_id === userId);
    const r = mine();
    if (!r) return false;
    if (Date.now() - r.at < LIVE_MIN_MS) return true; // ถี่เกิน = ทิ้ง (เพดานแยกจากข้อความ)
    const p = cleanLocation(raw);
    if ((await this.liveAllowed(userId)) !== "ok") {
      this.liveEnd(() => true);
      return false;
    }
    this.liveExpire();
    if (!mine()) return false; // จบระหว่างรอ D1 → ห้ามเขียนพิกัดกลับเข้ามา
    this.sql.exec("UPDATE live SET p = ?, at = ? WHERE id = ?", JSON.stringify(p), Date.now(), id);
    this.sendLive(id);
    return true;
  }

  /** หยุดของตัวเอง · id = null → ทุกชุดของคนนี้ในห้อง (ออกจากระบบ/ระงับ) · ไม่ต้องมีสิทธิ์ห้องแล้วก็หยุดได้ */
  async liveStop(room: string, userId: string, id: string | null): Promise<void> {
    if (this.room !== room) return;
    this.liveEnd((r) => r.user_id === userId && (!id || r.id === id));
  }
  /** เลิกเป็นเพื่อน = จบทั้งสองทาง */
  async liveStopAll(room: string): Promise<void> {
    if (this.room === room) this.liveEnd(() => true);
  }

  /** ถึงแล้ว: เครื่องคนแชร์เป็นคนคำนวณ · หยุด+ลบพิกัดก่อน แล้วส่งข้อความ 1 ครั้ง (nonce คงที่ = ส่งซ้ำได้ไม่ขึ้นซ้ำ) · หมดเวลา/หยุดก่อนถึง = ไม่ส่ง */
  async liveArrive(room: string, userId: string, id: string): Promise<boolean> {
    if (this.room !== room) return false;
    await this.authorize(userId);
    this.liveExpire();
    const r = this.row(id);
    if (!r || r.author_id !== userId || !r.live || r.deleted_at !== null) return false;
    if (this.liveRows().some((x) => x.id === id)) {
      if ((await this.liveAllowed(userId)) !== "ok") {
        this.liveEnd(() => true);
        return false;
      }
      this.liveExpire();
      this.liveEnd((x) => x.id === id, true);
    }
    const v = JSON.parse(String(this.row(id)?.live ?? "{}")) as { end?: number; arr?: true };
    if (!v.arr || Date.now() - (v.end ?? 0) > ARRIVE_RETRY_MS) return false;
    await this.sendMessage(room, userId, { nonce: `arrive:${id}` }, { live: { arrive: true } });
    return true;
  }

  // ═════════════════════ #chat-video-p2p (issue #265): ส่งวิดีโอจากเครื่องถึงเครื่อง — ที่นี่ตัดสินสิทธิ์และส่งต่อสัญญาณ ไม่เห็นไฟล์ ═════════════════════

  private getVid(): ActiveVid | null {
    const raw = this.meta("vid");
    return raw ? (JSON.parse(raw) as ActiveVid) : null;
  }
  private setVid(v: ActiveVid | null) {
    if (v) this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('vid', ?)", JSON.stringify(v));
    else this.sql.exec("DELETE FROM meta WHERE key = 'vid'");
  }
  private vidDeadline = (v: ActiveVid) => Math.min(v.until, v.gone ?? Infinity);
  private vidDue(): number {
    const v = this.getVid();
    const old = this.sql.exec<{ t: number | null }>("SELECT min(ended_at) AS t FROM vid_log").toArray()[0]?.t;
    return Math.min(v ? this.vidDeadline(v) : Infinity, old ? old + retentionDays(this.env) * 86_400_000 + 1000 : Infinity);
  }
  private async vidExpire() {
    const now = Date.now();
    const v = this.getVid();
    if (v && this.vidDeadline(v) <= now) await this.vidEnd(v, false, v.gone && v.gone <= now ? "away" : "timeout");
    this.sql.exec("DELETE FROM vid_log WHERE ended_at < ?", now - retentionDays(this.env) * 86_400_000);
  }

  /** เพื่อนกัน + ไม่บล็อก + บัญชีใช้ได้ + ผู้ใหญ่ทั้งคู่ (เกณฑ์เดียวกับสาย relay) · peerAge = คนรับยังไม่มีวันเกิด (บอกเจ้าตัวคนเดียว) */
  private async vidAllowed(from: string): Promise<{ r: "ok" | "age_required" | "no"; peer: string | null; peerAge?: boolean }> {
    if (this.env.CHAT_VIDEO_ENABLED !== "1") return { r: "no", peer: null };
    const peer = await this.dmPeer(from);
    if (!peer || !(await areFriends(this.env.DB, from, peer)) || !(await this.callAllowed(from, peer))) return { r: "no", peer: null };
    const now = Date.now();
    const noBirth = async (id: string) => !(await this.env.DB.prepare("SELECT birth_date FROM profiles WHERE id = ?").bind(id).first<{ birth_date: string | null }>())?.birth_date;
    if (await isMinorForCalls(this.env.DB, from, now)) return { r: (await noBirth(from)) ? "age_required" : "no", peer };
    if (await isMinorForCalls(this.env.DB, peer, now)) return { r: "no", peer, peerAge: await noBirth(peer) };
    return { r: "ok", peer };
  }

  /** คนส่งเสนอไฟล์ (services/video ตรวจรูปแบบแล้ว) → คนรับเห็นแผ่นถาม · ยังไม่มี WebRTC จนกว่าจะกดรับ */
  async vidOffer(room: string, userId: string, input: { id: string; size: number; type: string }): Promise<{ left: number }> {
    this.ensureRoom(room);
    await this.authorize(userId);
    await this.vidExpire();
    const a = await this.vidAllowed(userId);
    if (a.r === "age_required") throw new Error("age_required");
    const now = Date.now();
    const here = !!a.peer && this.present(now).has(a.peer);
    const take = async () => {
      if (!(await this.env.USER_HUB.get(this.env.USER_HUB.idFromName(userId)).vidTake(utcDay(now), VID.PER_DAY))) throw new Error("vid_limit");
    };
    if (a.r !== "ok" || !a.peer) {
      if (a.peer && a.peerAge && here) {
        await take();
        this.sendTo(a.peer, { t: "vid", id: input.id, op: "age", from: userId });
      }
      throw new Error("vid_unavailable");
    }
    const busy = () => {
      if (this.getCall()) throw new Error("call_busy");
      const v = this.getVid();
      if (v && v.id !== input.id) throw new Error("vid_busy");
      return v;
    };
    const dup = busy();
    if (dup) return { left: dup.until - now };
    if (!here) throw new Error("vid_away");
    await take();
    busy(); // ระหว่างจองโควตา อาจมีสาย/วิดีโออื่นเข้ามา
    const until = Date.now() + VID.OFFER_MS;
    this.setVid({ id: input.id, from: userId, to: a.peer, size: input.size, type: input.type, state: "offered", at: Date.now(), until });
    this.sendTo(a.peer, { t: "vid", id: input.id, op: "offer", from: userId, size: input.size, type: input.type, left: VID.OFFER_MS });
    await this.armAlarm();
    return { left: VID.OFFER_MS };
  }

  /** ขอเส้นทาง ICE ได้เฉพาะคู่ที่กดรับแล้ว (services/video) */
  async vidParty(room: string, userId: string, id: string): Promise<boolean> {
    this.ensureRoom(room);
    const v = this.getVid();
    return !!v && v.id === id && v.state === "active" && (v.from === userId || v.to === userId);
  }

  /** ส่งออกเหตุการณ์ (super admin เท่านั้น · ตรวจใน services/video) */
  async vidEvents(room: string): Promise<VidEvent[]> {
    this.ensureRoom(room);
    return this.sql.exec<VidEvent>("SELECT * FROM vid_log ORDER BY started_at DESC LIMIT 1000").toArray();
  }

  private async vidEnd(v: ActiveVid | null, ok: boolean, why?: VidWhy) {
    if (!v || this.getVid()?.id !== v.id) return;
    const now = Date.now();
    this.setVid(null);
    this.sql.exec("INSERT OR REPLACE INTO vid_log (id, from_id, to_id, size, relay, started_at, ended_at, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", v.id, v.from, v.to, v.size, v.relay ? 1 : 0, v.at, now, ok ? "ok" : (why ?? "lost"));
    for (const to of [v.from, v.to]) this.sendTo(to, { t: "vid", id: v.id, op: "end", ok, ...(ok ? {} : { why: why ?? "lost" }) });
    // กดรับแล้วเท่านั้นที่มีบรรทัดในห้อง (ปฏิเสธ/ไม่ตอบ = บอกคนส่งคนเดียว)
    if (v.state === "active") {
      const id = crypto.randomUUID();
      this.sql.exec("INSERT INTO messages (id, author_id, content, attachments, vid, created_at) VALUES (?, ?, NULL, '[]', ?, ?)", id, v.from, ok ? 1 : 0, now);
      this.broadcast({ t: "message", message: this.toMessage(this.row(id)!) });
      if (v.relay) await addMediaBytes(this.env.DB, utcDay(now), "turn_est", ok ? v.size : (v.bytes ?? 0)).catch(() => {});
    }
    await this.armAlarm();
  }

  /** ออกจากห้องครบทุกหน้า = รอกลับ ≤ VID.AWAY_MS (ข้อมูลอาจยังวิ่งตรงอยู่) */
  private async vidAway(userId: string) {
    const v = this.getVid();
    if (!v || (v.from !== userId && v.to !== userId)) return;
    this.setVid({ ...v, gone: Date.now() + VID.AWAY_MS });
    await this.armAlarm();
  }
  private async vidBack(ws: WebSocket, userId: string) {
    await this.vidExpire();
    const v = this.getVid();
    if (!v || (v.from !== userId && v.to !== userId)) return;
    const other = v.from === userId ? v.to : v.from;
    if (v.gone && this.online(undefined, true).includes(other)) this.setVid({ ...v, gone: undefined });
    if (v.state === "offered" && v.to === userId) this.send(ws, { t: "vid", id: v.id, op: "offer", from: v.from, size: v.size, type: v.type, left: v.until - Date.now() });
  }

  private vidSignals = 0;
  private async onVid(ws: WebSocket, userId: string, msg: Extract<ClientMsg, { t: "vid" }>) {
    const v = this.getVid();
    const gone = (why: VidWhy = "lost") => this.send(ws, { t: "vid", id: String(msg.id).slice(0, 64), op: "end", ok: false, why });
    if (!v || v.id !== msg.id || (v.from !== userId && v.to !== userId)) return msg.op === "signal" || msg.op === "stat" ? undefined : gone();
    const other = v.from === userId ? v.to : v.from;
    if (msg.op === "accept") {
      if (userId !== v.to || v.state !== "offered") return gone();
      const a = await this.vidAllowed(v.from); // ตรวจกับ D1 ซ้ำตอนเริ่ม
      const now = this.getVid();
      if (now?.id !== v.id || now.state !== "offered" || this.vidDeadline(now) <= Date.now()) return gone("timeout");
      if (a.r !== "ok" || a.peer !== v.to || this.getCall()) return this.vidEnd(now, false, "lost");
      this.vidSignals = 0;
      this.setVid({ ...now, state: "active", at: Date.now(), until: Date.now() + VID.MAX_MS });
      for (const w of this.ctx.getWebSockets(userId)) this.send(w, { t: "vid", id: v.id, op: "go", mine: w === ws });
      this.sendTo(other, { t: "vid", id: v.id, op: "go" });
      return this.armAlarm();
    }
    if (msg.op === "decline") return userId === v.to && v.state === "offered" ? this.vidEnd(v, false, "declined") : undefined;
    if (msg.op === "cancel") return this.vidEnd(v, false, "cancelled");
    if (v.state !== "active") return;
    if (msg.op === "done") return userId === v.to ? this.vidEnd(v, true) : undefined;
    if (msg.op === "fail") return this.vidEnd(v, false, msg.why === "bad_file" || msg.why === "link" ? msg.why : "lost");
    if (msg.op === "stat") {
      const bytes = Math.min(v.size, Math.max(v.bytes ?? 0, Math.floor(Number(msg.bytes) || 0)));
      this.setVid({ ...v, bytes, relay: !!v.relay || msg.relay === true });
      // เลิกเป็นเพื่อน/บล็อก/ระงับระหว่างส่ง = หยุด
      const a = await this.vidAllowed(v.from);
      if (a.r !== "ok") await this.vidEnd(this.getVid(), false, "lost");
      return;
    }
    if (msg.op === "signal") {
      if (++this.vidSignals > VID_SIGNALS_MAX) return;
      const d = vidSignal(msg.data);
      if (d) this.sendTo(other, { t: "vid", id: v.id, op: "signal", data: d });
    }
  }

  // ═════════════════════ ห้องเสียงกลุ่ม (SFU) — เรียกจาก Worker หลังตรวจสิทธิ์ ═════════════════════

  voiceState(): VoiceState {
    const rows = this.sql
      .exec<{ user_id: string; session_id: string; joined_at: number; tracks: string }>("SELECT * FROM voice ORDER BY joined_at")
      .toArray();
    const g = this.graces();
    const participants = rows.map((r) => ({ ...r, tracks: JSON.parse(r.tracks) as VoiceTrack[], ...(r.user_id in g ? { away: true } : {}) }));
    const videoTiles = participants.reduce((n, p) => n + p.tracks.filter((t) => t.kind !== "audio").length, 0);
    return { participants, videoTiles, maxVideoTiles: MAX_VIDEO_TILES };
  }

  async voiceJoin(room: string, userId: string, sessionId: string): Promise<VoiceState> {
    this.ensureRoom(room);
    // ห้องเซิร์ฟเวอร์ + แชทกลุ่ม (#esport-ring-groupcall) · DM 1:1 ใช้สาย P2P/TURN เดิม (Worker ตรวจ is_group แล้ว)
    if (!room.startsWith("channel:") && !room.startsWith("dm:")) throw new Error("voice_channel_only");
    await this.authorize(userId);
    const wasEmpty = this.voiceState().participants.length === 0;
    this.sql.exec(
      "INSERT INTO voice (user_id, session_id, joined_at, tracks) VALUES (?, ?, ?, '[]') ON CONFLICT (user_id) DO UPDATE SET session_id = excluded.session_id, joined_at = excluded.joined_at, tracks = '[]'",
      userId,
      sessionId,
      Date.now(),
    );
    const st = this.voiceState();
    this.broadcast({ t: "voice", state: st });
    if (room.startsWith("dm:")) {
      if (wasEmpty) await this.ringGroup(userId);
      else this.markGroupAnswered(userId);
    }
    return st;
  }

  async voiceSession(room: string, userId: string): Promise<string | null> {
    this.ensureRoom(room);
    return this.sql.exec<{ session_id: string }>("SELECT session_id FROM voice WHERE user_id = ?", userId).toArray()[0]?.session_id ?? null;
  }

  /**
   * จองช่องส่ง track ขึ้น SFU · วิดีโอ/แชร์จอรวมกัน ≤ 8 จอ · videoCapped = ถึงเพดานข้อมูลวันนี้ (ปิดวิดีโอใหม่ เสียงได้)
   * ทั้งคำขอผ่านหรือไม่ผ่านพร้อมกัน (client ส่งเสียงกับวิดีโอแยกคำขอ)
   */
  async voicePublish(room: string, userId: string, sessionId: string, tracks: VoiceTrack[], videoCapped: boolean): Promise<VoiceState> {
    this.ensureRoom(room);
    await this.authorize(userId);
    const me = this.sql.exec<{ session_id: string; tracks: string }>("SELECT session_id, tracks FROM voice WHERE user_id = ?", userId).toArray()[0];
    if (!me || me.session_id !== sessionId) throw new Error("not_in_voice");
    const mine = JSON.parse(me.tracks) as VoiceTrack[];
    const add = tracks.filter((t) => !mine.some((m) => m.trackName === t.trackName));
    const newVideo = add.filter((t) => t.kind !== "audio").length;
    if (newVideo > 0) {
      if (videoCapped) throw new Error("video_capped");
      if (this.voiceState().videoTiles + newVideo > MAX_VIDEO_TILES) throw new Error("video_slots_full");
    }
    this.sql.exec("UPDATE voice SET tracks = ? WHERE user_id = ?", JSON.stringify([...mine, ...add]), userId);
    const st = this.voiceState();
    this.broadcast({ t: "voice", state: st });
    return st;
  }

  async voiceUnpublish(room: string, userId: string, trackNames: string[]): Promise<VoiceState> {
    this.ensureRoom(room);
    const me = this.sql.exec<{ tracks: string }>("SELECT tracks FROM voice WHERE user_id = ?", userId).toArray()[0];
    if (me) {
      const left = (JSON.parse(me.tracks) as VoiceTrack[]).filter((t) => !trackNames.includes(t.trackName));
      this.sql.exec("UPDATE voice SET tracks = ? WHERE user_id = ?", JSON.stringify(left), userId);
    }
    const st = this.voiceState();
    this.broadcast({ t: "voice", state: st });
    return st;
  }

  async voiceLeave(room: string, userId: string): Promise<VoiceState> {
    this.ensureRoom(room);
    this.rememberVoiceLeft(userId);
    this.sql.exec("DELETE FROM voice WHERE user_id = ?", userId);
    const st = this.voiceState();
    this.broadcast({ t: "voice", state: st });
    this.groupCallMaybeEnded();
    return st;
  }

  // ───────── โทรกลุ่มใน DM กลุ่ม (#esport-ring-groupcall) ─────────

  /** คนแรกเข้าห้องเสียง = เรียกสมาชิกทุกคนพร้อมกัน (ยกเว้นคนที่บล็อกกับคนโทร) ผ่าน UserHub + push */
  private async ringGroup(starter: string) {
    const room = this.room!;
    const id = room.slice(3);
    const callId = `g-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('gcall', ?)", JSON.stringify({ id: callId, starter, at: Date.now(), answered: false }));
    const rows = await this.env.DB.prepare(
      `SELECT d.user_id AS id FROM dm_members d WHERE d.thread_id = ?1 AND d.user_id <> ?2
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = d.user_id AND b.blocked_id = ?2) OR (b.blocker_id = ?2 AND b.blocked_id = d.user_id))`,
    )
      .bind(id, starter)
      .all<{ id: string }>();
    const ids = rows.results.map((r) => r.id);
    if (!ids.length) return;
    const who = await this.env.DB.prepare("SELECT coalesce(display_name, username) AS name FROM profiles WHERE id = ?").bind(starter).first<{ name: string | null }>();
    this.ctx.waitUntil(notifyUsers(this.env, ids, { t: "call", action: "ring", room, callId, from: starter, name: who?.name ?? null, video: false, group: true }));
    if (pushOn(this.env)) for (const uid of ids) await this.queuePush("call", starter, uid, `audio|${callId}|${Date.now()}`);
  }

  private groupCall(): { id: string; starter: string; at: number; answered: boolean; answeredAt?: number } | null {
    const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'gcall'").toArray()[0];
    return r ? JSON.parse(r.value) : null;
  }

  private markGroupAnswered(userId: string) {
    const g = this.groupCall();
    if (!g || g.answered || g.starter === userId) return;
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('gcall', ?)", JSON.stringify({ ...g, answered: true, answeredAt: Date.now() }));
  }

  /** ห้องเสียงกลุ่มว่าง = จบสาย: หยุดเสียงเรียกทุกคน · ไม่มีใครรับ = การ์ด "สายที่ไม่ได้รับ" ในแชทกลุ่ม */
  private groupCallMaybeEnded(at = Date.now()) {
    const room = this.room;
    if (!room?.startsWith("dm:") || this.voiceState().participants.length > 0) return;
    const g = this.groupCall();
    if (!g) return;
    this.sql.exec("DELETE FROM meta WHERE key = 'gcall'");
    this.sql.exec("DELETE FROM push_outbox WHERE kind = 'call'"); // หยุด push สายกลุ่มที่รอส่งซ้ำ
    this.ctx.waitUntil(
      (async () => {
        const rows = await this.env.DB.prepare("SELECT user_id AS id FROM dm_members WHERE thread_id = ? AND user_id <> ?").bind(room.slice(3), g.starter).all<{ id: string }>();
        await notifyUsers(this.env, rows.results.map((r) => r.id), { t: "call", action: "end", room, callId: g.id, reason: "ended" });
      })().catch(() => {}),
    );
    if (!g.answered) this.missedCall({ id: g.id, caller: g.starter, callee: "", video: false, state: "ringing", at: g.at }, "no_answer");
    // #call-history: มีคนรับ = การ์ด "สายกลุ่ม" + ความยาวจากคนแรกที่รับถึงคนสุดท้ายออก (ห้องเสียงของเซิร์ฟเวอร์ไม่มี gcall = ไม่ทำ)
    else this.callLog(g.id, g.starter, g.answeredAt ?? g.at, Math.min(at, Date.now()), false, true);
  }

  /** track ที่ขอดึงต้องเป็นของคนในห้องนี้จริง (กันดึงสื่อข้ามห้อง) */
  async voiceTracksExist(room: string, pulls: { sessionId: string; trackName: string }[]): Promise<boolean> {
    this.ensureRoom(room);
    const st = this.voiceState();
    return pulls.every((p) => st.participants.some((x) => x.session_id === p.sessionId && x.tracks.some((t) => t.trackName === p.trackName)));
  }

  // ═════════════════════ มิเตอร์ข้อมูล: รวบไบต์จาก client แล้วเขียน D1 ตอน alarm ═════════════════════

  private meta(key: string): string | null {
    return this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? null;
  }

  private rememberVoiceLeft(userId: string) {
    const r = this.sql.exec<{ joined_at: number }>("SELECT joined_at FROM voice WHERE user_id = ?", userId).toArray()[0];
    if (r) this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", `voice_left:${userId}`, JSON.stringify({ joinedAt: r.joined_at, leftAt: Date.now(), rate: this.voiceRate(userId) }));
  }

  /** บิตเรตรับสูงสุด (bps) ของ userId ในห้องเสียง = ผลรวม track ของคนอื่น */
  private voiceRate(userId: string): number {
    return this.voiceState()
      .participants.filter((p) => p.user_id !== userId)
      .reduce((n, p) => n + p.tracks.reduce((m, t) => m + RATE_BPS[t.kind], 0), 0);
  }

  /** ช่วงเวลา + บิตเรตที่ userId รับได้จริงสำหรับ kind นี้ (null = ไม่ได้อยู่ในสาย/ห้อง → ไม่รับรายงาน) */
  private statsWindow(userId: string, kind: "sfu" | "turn" | "p2p"): { from: number; to: number; bps: number } | null {
    const now = Date.now();
    if (kind === "sfu") {
      const r = this.sql.exec<{ joined_at: number }>("SELECT joined_at FROM voice WHERE user_id = ?", userId).toArray()[0];
      if (r) return { from: r.joined_at, to: now, bps: this.voiceRate(userId) };
      const left = this.meta(`voice_left:${userId}`);
      if (!left) return null;
      const l = JSON.parse(left) as { joinedAt: number; leftAt: number; rate: number };
      return now - l.leftAt <= STATS_GRACE_MS ? { from: l.joinedAt, to: l.leftAt, bps: l.rate } : null;
    }
    const c = this.getCall();
    const rate = (video: boolean) => RATE_BPS.audio + (video ? RATE_BPS.video : 0);
    if (c && c.state === "active" && (c.caller === userId || c.callee === userId)) return { from: c.at, to: now, bps: rate(c.video) };
    const last = this.meta("call_last");
    if (!last) return null;
    const l = JSON.parse(last) as { caller: string; callee: string; video: boolean; activeAt: number; endedAt: number };
    if ((l.caller !== userId && l.callee !== userId) || now - l.endedAt > STATS_GRACE_MS) return null;
    return { from: l.activeAt, to: l.endedAt, bps: rate(l.video) };
  }

  /** รับไบต์จาก client ได้ไม่เกินที่เป็นไปได้ในช่วงเวลาที่ยังไม่ถูกนับ (ต่อผู้ใช้ ต่อ kind) */
  private addStats(userId: string, kind: "sfu" | "turn" | "p2p", bytes: number) {
    if (!["sfu", "turn", "p2p"].includes(kind) || !(bytes > 0)) return;
    const w = this.statsWindow(userId, kind);
    if (!w) return;
    const atKey = `stats_at:${userId}:${kind}`;
    const from = Math.max(w.from, Number(this.meta(atKey) ?? "0"));
    if (w.to <= from) return;
    const budget = ((w.bps * STATS_OVERHEAD) / 8) * ((w.to - from) / 1000);
    const accepted = Math.min(Math.round(bytes), Math.floor(budget));
    if (accepted <= 0) return;
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", atKey, String(w.to));
    const key = `media_${kind}`;
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, String(Number(this.meta(key) ?? "0") + accepted));
  }

  /** ข้อความในห้องของเซิร์ฟเวอร์ที่ผูกเกม → game_activity_daily (1 คำสั่งต่อรอบ flush) */
  private async flushGameActivity() {
    const room = this.room;
    const n = Number(this.meta("msg_count") ?? "0");
    if (!room?.startsWith("channel:") || n <= 0) return;
    await this.env.DB.prepare(
      `INSERT INTO game_activity_daily (day, zone, game_id, messages)
       SELECT ?, s.country_zone, s.game_id, ? FROM channels c JOIN servers s ON s.id = c.server_id
       WHERE c.id = ? AND s.game_id IS NOT NULL
       ON CONFLICT (day, zone, game_id) DO UPDATE SET messages = messages + excluded.messages`,
    )
      .bind(utcDay(), n, room.slice("channel:".length))
      .run();
    this.sql.exec("DELETE FROM meta WHERE key = 'msg_count'");
  }

  /** ใช้ใน test: ค่าที่รอเขียน D1 */
  async pendingStats(): Promise<Record<string, number>> {
    return Object.fromEntries((["sfu", "turn", "p2p"] as const).map((k) => [k, Number(this.meta(`media_${k}`) ?? "0")]));
  }

  private async flushStats() {
    const day = utcDay();
    for (const [kind, source] of [
      ["sfu", "sfu_est"],
      ["turn", "turn_est"],
      ["p2p", "p2p"],
    ] as const) {
      const key = `media_${kind}`;
      const v = Number(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = ?", key).toArray()[0]?.value ?? "0");
      if (v > 0) {
        await addMediaBytes(this.env.DB, day, source, v);
        this.sql.exec("DELETE FROM meta WHERE key = ?", key);
      }
    }
  }

  private setLastPreview(p: { id: string; author: string; text: string | null }) {
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_preview', ?)", JSON.stringify(p));
  }

  private lastPreview(): { id: string; author: string; text: string | null } | null {
    const r = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'last_preview'").toArray()[0];
    return r ? JSON.parse(r.value) : null;
  }

  /** ข้อความล่าสุดถูกซ่อน/ลบ → ล้างตัวอย่างในรายการแชท (ไม่ให้ข้อความที่ลบแล้วค้างใน D1) */
  private async clearPreviewIf(pred: (p: { id: string; author: string }) => boolean) {
    const p = this.lastPreview();
    if (p && p.text !== null && pred(p)) {
      this.setLastPreview({ ...p, text: null });
      await this.flushNow();
    }
  }

  // ───────── หน่วงรวบการเขียน last_message_at ลง D1 (ประหยัดโควตาเขียนของ Free) ─────────

  private async scheduleFlush() {
    const due = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'flush_due'").toArray()[0];
    if (!due) this.sql.exec("INSERT INTO meta (key, value) VALUES ('flush_due', ?)", String(Date.now() + FLUSH_DELAY_MS));
    await this.armAlarm();
  }

  /** alarm เดียวของ DO = เวลาที่เร็วที่สุดระหว่าง push ที่รอส่ง กับรอบเขียน D1 */
  private async armAlarm() {
    const due = Number(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'flush_due'").toArray()[0]?.value ?? 0);
    // สายเข้า = ส่งทันที · ข้อความ = รวบ ~1.5 วิ
    const push = this.sql.exec<{ t: number | null }>(`SELECT min(CASE kind WHEN 'call' THEN created_at - ${PUSH_DELAY_MS} ELSE created_at END) AS t FROM push_outbox`).toArray()[0]?.t;
    const graceAt = Math.min(Infinity, ...Object.values(this.graces()));
    const react = this.sql.exec<{ t: number | null }>("SELECT min(notify_at) AS t FROM reactions WHERE notify_at IS NOT NULL").toArray()[0]?.t;
    const up = this.sql.exec<{ t: number | null }>("SELECT min(created_at) AS t FROM uploads WHERE gone = 0").toArray()[0]?.t;
    const live = this.sql.exec<{ t: number | null }>("SELECT min(until) AS t FROM live").toArray()[0]?.t;
    const times = [due || Infinity, push ? push + PUSH_DELAY_MS : Infinity, graceAt, react || Infinity, up ? up + UPLOAD_TTL_MS : Infinity, live || Infinity, this.vidDue()];
    const next = Math.min(...times);
    if (next === Infinity) return;
    const cur = await this.ctx.storage.getAlarm();
    if (cur === null || cur > next) await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 50));
  }

  async alarm() {
    // #call-bg-keep: หมดเวลารอต่อกลับ (ไม่ต้องเขียน D1 · ทำก่อนเช็กช่วงย้าย D1)
    const graceFired = this.expireGraces();
    const liveFired = this.liveExpire() > 0; // #live-location: หมดเวลา = ลบพิกัด แม้ไม่มีใครเปิดห้อง/DO เพิ่งตื่น
    await this.vidExpire();
    // ช่วงย้าย D1 (อ่านอย่างเดียว · #esport-d1-apac): เลื่อนการเขียน D1 ออกไป 30 วิ (ข้อความในห้องยังส่ง/รับได้ตามปกติ)
    if (this.env.D1_READONLY === "1") {
      await this.ctx.storage.setAlarm(Date.now() + 30_000);
      return;
    }
    const hadPush = (this.sql.exec<{ n: number }>("SELECT (SELECT count(*) FROM push_outbox) + (SELECT count(*) FROM reactions WHERE notify_at IS NOT NULL) AS n").toArray()[0]?.n ?? 0) > 0;
    await this.sendReactPushes(await this.sendPushes());
    await this.sweepUploads();
    const due = Number(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'flush_due'").toArray()[0]?.value ?? 0);
    // alarm นี้ตั้งไว้เพื่อ flush (ไม่มี push ค้าง และไม่ได้ตื่นมาเพราะหมดเวลารอต่อกลับ) หรือถึงเวลา flush แล้ว
    if (due && ((!hadPush && !graceFired && !liveFired) || due <= Date.now() + 100)) {
      this.sql.exec("DELETE FROM meta WHERE key = 'flush_due'");
      await this.flushNow();
    }
    await this.armAlarm();
  }

  // ═════════════════════ แจ้งเตือน push (#esport-discordlike PR-A) ═════════════════════

  private async queuePush(kind: "msg" | "call" | "call_end", author: string, target: string | null, content: string | null) {
    if (!this.room || !pushOn(this.env)) return;
    this.sql.exec("INSERT INTO push_outbox (kind, author, target, content, created_at) VALUES (?, ?, ?, ?, ?)", kind, author, target, content, Date.now());
    await this.armAlarm();
  }

  /** ส่งรวบ ≤ PUSH_BUDGET ต่อรอบ · เหลือ = รอบถัดไป · คนที่เปิดห้องอยู่ = ไม่ต้องแจ้ง */
  private async sendPushes(): Promise<number> {
    const room = this.room;
    let budget = PUSH_BUDGET;
    if (!room) return budget;
    const jobs = this.sql.exec<{ id: number; kind: string; author: string; target: string | null; content: string | null; created_at: number }>("SELECT * FROM push_outbox ORDER BY id LIMIT 20").toArray();
    if (!jobs.length) return budget;
    const now = Date.now();
    const here = this.present(now);
    const site = this.env.SITE_URL ? new URL(this.env.SITE_URL).origin : undefined;
    // คนที่เห็นแอปอยู่หน้าอื่นตอนข้อความเข้า (UserHub) = แอปเล่นเสียงสั้นเอง ไม่ต้อง push
    const hubSeen = new Map<string, number>(Object.entries(JSON.parse(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'hub_seen'").toArray()[0]?.value ?? "{}") as Record<string, number>));
    const names = new Map<string, { name: string; avatar: string | null }>();
    const profileOf = async (uid: string) => {
      if (!names.has(uid)) {
        const r = await this.env.DB.prepare(`SELECT p.display_name, p.username, ${avatarSql()} AS avatar_url FROM profiles p WHERE p.id = ?`).bind(uid).first<{ display_name: string | null; username: string | null; avatar_url: string | null }>();
        names.set(uid, { name: r?.display_name || (r?.username ? `@${r.username}` : "AaiixZ Chat"), avatar: r?.avatar_url ?? null });
      }
      return names.get(uid)!;
    };
    const roomTitle = await this.pushRoomTitle(room);
    const roomUrl = `/c/${encodeURIComponent(room)}`;
    for (const j of jobs) {
      if (budget <= 0) break;
      if (j.kind === "call" && j.created_at > now + 100) continue; // ส่งซ้ำรอบถัดไป ยังไม่ถึงเวลา
      this.sql.exec("DELETE FROM push_outbox WHERE id = ?", j.id);
      if (j.kind === "call_end") {
        // แทนที่แจ้งเตือนสายเข้า (tag call-<id> เดียวกัน) ด้วย "สายที่ไม่ได้รับ" / "รับสายแล้ว" — หยุดค้าง/สั่น
        const [status, id, reason, media] = (j.content ?? "").split("|");
        const peer = await profileOf(j.author);
        const who = peer.name;
        const missedWord = (L: PushText) => pushLabel(parsePreview(media === "video" ? "📹" : "📞"), L);
        budget -= await deliver(this.env, {
          users: j.target ? [j.target] : [],
          room,
          title: who,
          body: status === "answered" ? "✅" : "📵",
          text: (L) => (status === "answered" ? { title: L.answered, body: who } : { title: L.missedFrom.replace("{name}", who), body: missedWord(L), callBack: L.callBack }),
          from: { id: j.author, name: who, avatar: peer.avatar },
          ptype: "call",
          // พลาดสาย = ปุ่ม "โทรกลับ" เปิดห้องแล้วโทรทันที (#call-ring-max)
          callback: status === "missed" ? `${roomUrl}?callback=${media === "video" ? "video" : "voice"}` : undefined,
          url: roomUrl,
          tag: id ? `call-${id}` : undefined,
          urgent: true,
          ttl: 60,
          kind: "call_end",
          ended: status === "answered" ? "answered" : "missed",
          reason: reason || (status === "answered" ? "answered" : "ended"),
          site,
        }, budget);
        continue;
      }
      if (j.kind === "call") {
        const [callKind, callId, t0s] = (j.content ?? "").split("|");
        const t0 = Number(t0s) || j.created_at;
        // ยังดังอยู่ + คนรับยังไม่เห็นห้อง → ส่ง · ไม่งั้นหยุด (รับ/ปฏิเสธ/วาง/เปิดแอปแล้ว)
        let ringing: boolean;
        if (callId?.startsWith("g-")) {
          const g = this.groupCall();
          ringing = !!g && g.id === callId && !this.voiceState().participants.some((p) => p.user_id === j.target);
        } else {
          const c = this.getCall();
          ringing = !!c && c.id === callId && c.state === "ringing";
        }
        const first = j.created_at <= t0 + 1000; // รอบแรก (ไม่ใช่รอบส่งซ้ำ ~5 วิ)
        if (!ringing || !j.target) continue;
        // #call-push-always: รอบแรก + มีหน้าเปิด (ห้องนี้ หรือแท็บแอปที่เห็นอยู่) = ส่ง FCM อย่างเดียว · รอบส่งซ้ำ (web push เท่านั้น) มีหน้าเปิด = หยุดเหมือนเดิม
        const inRoom = here.has(j.target);
        const tabs = first ? (inRoom ? 0 : await visibleTabs(this.env, j.target)) : 0;
        if (!first && (inRoom || (now - t0 > CALL_PUSH_EVERY_MS && (await visibleTabs(this.env, j.target)) > 0))) continue;
        const fcmOnly = first && (inRoom || tabs > 0);
        const caller = await profileOf(j.author);
        const who = caller.name;
        const stats: PushStats = { web: 0, fcm: 0, ok: 0, errors: {} };
        budget -= await deliver(this.env, {
          users: [j.target],
          room,
          title: who,
          body: callKind === "video" ? "📹" : "📞",
          text: (L) => ({ title: (callKind === "video" ? L.videoFrom : L.callFrom).replace("{name}", who), body: L.tap, answer: L.answer, decline: L.decline }),
          url: `${roomUrl}?answer=${encodeURIComponent(callId)}`,
          tag: `call-${callId}`,
          kind: "call",
          call: { room, id: callId },
          urgent: true,
          ttl: callPushTtl(t0, now),
          site,
          // #call-push-fcm: data ของแอป Android · ส่ง FCM รอบแรกรอบเดียว (แอปดังเองจนถึง exp = เริ่มดัง + 45 วิ)
          from: { id: j.author, name: who, avatar: caller.avatar },
          callKind: callKind === "video" ? "video" : "audio",
          exp: t0 + RING_TIMEOUT_MS,
          repeat: j.created_at > t0 + 1000,
          fcmOnly,
          stats,
        }, budget);
        // #push-skip-reason: ผลรอบแรก (sent / skip-no-device / fail-<รหัส>) · สายกลุ่มยังไม่มีแถว (บันทึกตอนนี้)
        if (first && callId) {
          const res = fcmOnly && stats.fcm === 0 ? "skip-open-page" : resultFromStats(stats);
          if (callId.startsWith("g-")) await recordCallPush(this.env.DB, j.target, callId, { result: res, devicesOk: stats.ok, here: inRoom, hubs: tabs }, t0);
          else await settleCallPush(this.env.DB, j.target, callId, res, stats.ok, { here: inRoom });
        }
        // รอบถัดไปใน ~5 วิ จนครบ 30 วิ
        if (now + CALL_PUSH_EVERY_MS - t0 < CALL_PUSH_FOR_MS) {
          this.sql.exec("INSERT INTO push_outbox (kind, author, target, content, created_at) VALUES ('call', ?, ?, ?, ?)", j.author, j.target, j.content, now + CALL_PUSH_EVERY_MS);
        }
        continue;
      }
      // #sticker-auto-lang: แจ้งเตือนบอกคำบนสติกเกอร์ตามภาษาผู้รับ (ตัวเดิมที่ไม่มีคำแปล = 🙂 เหมือนเดิม)
      // #notify-look: คำแทนอิโมจี + ชนิด + คนส่ง
      const sender = await profileOf(j.author);
      const who = sender.name;
      const msg = messagePush(j.content, who);
      const users = (await messageRecipients(this.env.DB, room, j.author, msg.body)).filter((u) => !here.has(u) && !((hubSeen.get(u) ?? 0) > now));
      budget -= await deliver(this.env, {
        users,
        room,
        title: roomTitle ? `${who} · ${roomTitle}` : who,
        ...msg,
        from: { id: j.author, name: who, avatar: sender.avatar },
        roomName: roomTitle,
        url: roomUrl,
        urgent: true, // #notify-contract-v2 ข้อ 4: ข้อความ Urgency high TTL 86400
        ttl: 86400,
        site,
        mid: j.target ?? undefined,
        // #icon-badge-count-chat: ห้องนี้นับจำนวนข้อความจริง (SQLite ของ DO) · ห้องอื่นห้องละ 1
        roomUnread: (uid, since) => this.unreadSince(uid, since),
      }, budget);
    }
    return budget;
  }

  /** รูปที่เจ้าตัวเลือกใช้ (ตัวอักษร = ไม่มี) */
  private async pushAvatar(uid: string): Promise<string | null> {
    return (await this.env.DB.prepare(`SELECT ${avatarSql()} AS a FROM profiles p WHERE p.id = ?`).bind(uid).first<{ a: string | null }>())?.a ?? null;
  }

  private async pushRoomTitle(room: string): Promise<string | null> {
    const [kind, id] = room.split(":");
    if (kind === "channel") {
      const r = await this.env.DB.prepare("SELECT c.name, s.name AS server FROM channels c JOIN servers s ON s.id = c.server_id WHERE c.id = ?").bind(id).first<{ name: string; server: string }>();
      return r ? `#${r.name} (${r.server})` : null;
    }
    const r = await this.env.DB.prepare("SELECT is_group, name FROM dm_threads WHERE id = ?").bind(id).first<{ is_group: number; name: string | null }>();
    return r?.is_group ? r.name ?? null : null;
  }

  async flushNow() {
    await this.expireFiles();
    await this.flushStats();
    await this.flushGameActivity();
    const room = this.room;
    const last = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'last_message_at'").toArray()[0];
    if (!room || !last) return;
    const [kind, id] = room.split(":");
    const table = kind === "channel" ? "channels" : "dm_threads";
    const p = this.lastPreview();
    await this.env.DB.prepare(`UPDATE ${table} SET last_message_at = ?, last_preview = ?, last_author = ? WHERE id = ?`)
      .bind(Number(last.value), p?.text ?? null, p?.author ?? null, id)
      .run();
  }
}
