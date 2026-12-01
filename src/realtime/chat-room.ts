/**
 * ChatRoom — Durable Object 1 ตัวต่อห้อง (room = 'channel:<id>' | 'dm:<id>')
 * - SQLite ของ DO เก็บข้อความถาวร (ดูเหตุผลใน docs/handover-esport.md)
 * - WebSocket Hibernation: ห้องเงียบไม่กิน duration · state ต่อ socket อยู่ใน serializeAttachment
 * - presence / typing / ยังไม่อ่าน (เขียน read_states + last_message_at ลง D1 แบบหน่วงรวบ)
 * - ทุกการส่ง/แก้/ลบ ตรวจสิทธิ์ซ้ำกับ D1 ผ่าน authz.roomAccess (สมาชิก/บล็อก/สถานะบัญชี) — ไม่เชื่อ client
 */
import { DurableObject } from "cloudflare:workers";
import { isActive, roomAccess } from "@/server/authz";
import type { Env } from "@/server/env";
import { isPublishedSticker } from "@/server/services/stickers";
import { ATTACHMENT_MIME, MAX_FALLBACK_BYTES, type ClientMsg, type Message, type ServerMsg } from "./protocol";

const MAX_CONTENT = 4000;
const MAX_ATTACHMENTS = 10;
const HISTORY_PAGE = 50;
const FLUSH_DELAY_MS = 15_000;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 15;

interface SocketState {
  userId: string;
  canModerate: boolean;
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

export class ChatRoom extends DurableObject<Env> {
  private sql: SqlStorage;
  private rate = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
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
      -- รูปแนบสำรองเมื่อยังไม่เปิด R2 (#esport-p1) · key เดียวกับ R2
      CREATE TABLE IF NOT EXISTS blobs (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
    `);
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

  private toMessage(r: Row, revealDeleted = false): Message {
    const hidden = r.deleted_at !== null && !revealDeleted;
    return {
      id: r.id,
      seq: r.seq,
      author_id: r.author_id,
      content: hidden ? null : r.content,
      attachments: hidden ? [] : (JSON.parse(r.attachments) as string[]),
      sticker_id: hidden ? null : r.sticker_id,
      reply_to: r.reply_to,
      edited_at: r.edited_at,
      deleted_at: r.deleted_at,
      created_at: r.created_at,
    };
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
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [userId]);
    server.serializeAttachment({ userId, canModerate: request.headers.get("x-eh-mod") === "1" } satisfies SocketState);
    this.send(server, { t: "hello", room, history: this.history(null), online: this.online() });
    this.broadcast({ t: "presence", online: this.online() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const st = ws.deserializeAttachment() as SocketState;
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
        case "typing":
          return this.broadcast({ t: "typing", user_id: st.userId }, ws);
        case "history":
          return this.send(ws, { t: "history", messages: this.history(msg.before ?? null) });
        case "read":
          await this.markRead(st.userId);
          return;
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

  private broadcast(msg: ServerMsg, except?: WebSocket) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(data);
      } catch {
        // ข้าม
      }
    }
  }

  private online(exclude?: WebSocket): string[] {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      ids.add((ws.deserializeAttachment() as SocketState).userId);
    }
    return [...ids];
  }

  // ───────── ตรวจสิทธิ์ (ทุกครั้ง กับ D1) ─────────

  private async authorize(userId: string) {
    const room = this.room;
    if (!room) throw new Error("room_forbidden");
    const access = await roomAccess(this.env.DB, userId, room);
    if (!access || !(await isActive(this.env.DB, userId))) throw new Error("room_forbidden");
    return access;
  }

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
    input: { nonce?: string; content?: string | null; attachments?: string[]; sticker_id?: string | null; reply_to?: string | null },
  ): Promise<Message> {
    this.ensureRoom(room);
    const access = await this.authorize(userId);
    if (!access.canPost) throw new Error("blocked");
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
    for (const key of attachments) {
      if (typeof key !== "string" || !key.startsWith(prefix) || key.includes("..")) throw new Error("invalid_attachment");
      const ext = key.split(".").pop() ?? "";
      if (!Object.values(ATTACHMENT_MIME).includes(ext)) throw new Error("invalid_attachment");
    }
    if (input.sticker_id && !(await isPublishedSticker(this.env.DB, input.sticker_id))) throw new Error("invalid_sticker");
    if (!content && attachments.length === 0 && !input.sticker_id) throw new Error("empty_message");
    if (input.reply_to && !this.row(input.reply_to)) throw new Error("invalid_reply");

    const id = crypto.randomUUID();
    const now = Date.now();
    this.sql.exec(
      `INSERT INTO messages (id, author_id, content, attachments, sticker_id, reply_to, nonce, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      userId,
      content,
      JSON.stringify(attachments),
      input.sticker_id ?? null,
      input.reply_to ?? null,
      input.nonce ?? null,
      now,
    );
    const m = this.toMessage(this.row(id)!);
    this.broadcast({ t: "message", message: m });
    this.sql.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_message_at', ?)", String(now));
    await this.scheduleFlush();
    return m;
  }

  async editMessage(userId: string, id: string, content: string): Promise<Message> {
    await this.authorize(userId);
    const r = this.row(id);
    if (!r || r.author_id !== userId) throw new Error("forbidden");
    if (r.deleted_at !== null) throw new Error("message_deleted");
    const c = content?.trim();
    if (!c && JSON.parse(r.attachments).length === 0 && !r.sticker_id) throw new Error("empty_message");
    if (c && c.length > MAX_CONTENT) throw new Error("content_too_long");
    this.sql.exec("UPDATE messages SET content = ?, edited_at = ? WHERE id = ?", c || null, Date.now(), id);
    const m = this.toMessage(this.row(id)!);
    this.broadcast({ t: "update", message: m });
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
    this.sql.exec("UPDATE messages SET deleted_at = ?, deleted_by = ? WHERE id = ?", Date.now(), userId, id);
    this.broadcast({ t: "update", message: this.toMessage(this.row(id)!) });
    return true;
  }

  /** ใช้ตอนรายงาน/รีวิว (ผู้เรียกตรวจสิทธิ์แล้ว) · revealDeleted = เห็นเนื้อหาที่ถูกซ่อน */
  async getMessage(id: string, revealDeleted: boolean): Promise<(Message & { deleted_by: string | null }) | null> {
    const r = this.row(id);
    return r ? { ...this.toMessage(r, revealDeleted), deleted_by: r.deleted_by } : null;
  }

  /** ประวัติข้อความ (ผู้เรียกตรวจสิทธิ์แล้ว) */
  history(before: number | null, limit = HISTORY_PAGE): Message[] {
    const rows = before
      ? this.sql.exec<Row>("SELECT * FROM messages WHERE seq < ? ORDER BY seq DESC LIMIT ?", before, limit).toArray()
      : this.sql.exec<Row>("SELECT * FROM messages ORDER BY seq DESC LIMIT ?", limit).toArray();
    return rows.reverse().map((r) => this.toMessage(r));
  }

  async historyFor(room: string, userId: string, before: number | null): Promise<Message[]> {
    this.ensureRoom(room);
    await this.authorize(userId);
    return this.history(before);
  }

  /** จำนวนข้อความหลังเวลาที่อ่านล่าสุด (ไม่นับของตัวเอง) */
  async unreadCount(room: string, userId: string, since: number): Promise<number> {
    this.ensureRoom(room);
    await this.authorize(userId);
    const r = this.sql
      .exec<{ n: number }>("SELECT count(*) AS n FROM messages WHERE created_at > ? AND author_id <> ? AND deleted_at IS NULL", since, userId)
      .toArray()[0];
    return r?.n ?? 0;
  }

  private async markRead(userId: string) {
    const room = this.room;
    if (!room) return;
    await this.env.DB.prepare(
      `INSERT INTO read_states (user_id, room, last_read_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id, room) DO UPDATE SET last_read_at = excluded.last_read_at`,
    )
      .bind(userId, room, Date.now())
      .run();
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
  }

  async getBlob(key: string): Promise<{ type: string; data: ArrayBuffer } | null> {
    const r = this.sql.exec<{ type: string; data: ArrayBuffer }>("SELECT type, data FROM blobs WHERE key = ?", key).toArray()[0];
    return r ? { type: r.type, data: r.data } : null;
  }

  /** ลบข้อความทั้งหมดของผู้ใช้ (ลบบัญชี) + ตัด socket */
  async purgeAuthor(userId: string): Promise<number> {
    const n = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM messages WHERE author_id = ?", userId).toArray()[0]?.n ?? 0;
    this.sql.exec("DELETE FROM messages WHERE author_id = ?", userId);
    this.sql.exec("DELETE FROM blobs WHERE key LIKE ?", `att/%/%/${userId}/%`);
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
    return sockets.length;
  }

  // ───────── หน่วงรวบการเขียน last_message_at ลง D1 (ประหยัดโควตาเขียนของ Free) ─────────

  private async scheduleFlush() {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + FLUSH_DELAY_MS);
    }
  }

  async alarm() {
    await this.flushNow();
  }

  async flushNow() {
    const room = this.room;
    const last = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'last_message_at'").toArray()[0];
    if (!room || !last) return;
    const [kind, id] = room.split(":");
    const table = kind === "channel" ? "channels" : "dm_threads";
    await this.env.DB.prepare(`UPDATE ${table} SET last_message_at = ? WHERE id = ?`).bind(Number(last.value), id).run();
  }
}
