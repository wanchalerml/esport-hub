/**
 * UserHub (#esport-realtime): Durable Object 1 ตัว/ผู้ใช้ · WebSocket เส้นเดียวต่อแท็บ ทุกหน้าในแอป (Hibernation API)
 * - Worker ตรวจ session + บัญชี active ก่อนต่อ (header ตั้งโดย Worker) · ping ตอบอัตโนมัติไม่ปลุก DO (ไม่กินโควตา)
 * - ผู้ส่ง event (ChatRoom / services) เรียก RPC notify() — ส่งเฉพาะ event ของผู้ใช้คนนี้ (ผู้ส่งกรองสิทธิ์/บล็อกแล้ว)
 * - เก็บ event ล่าสุด 200 รายการ + seq: หลุดแล้วต่อใหม่ client ขอ sync after=<seq> ได้ส่วนที่พลาด · เกิน = full (โหลดรายการใหม่)
 * - kick(): ออกจากระบบ/ถูกระงับ/ถูกแบน = ตัดทุกแท็บ
 */
import { DurableObject } from "cloudflare:workers";
import type { Env } from "@/server/env";

export type HubEvent =
  /** มีข้อความใหม่ในห้อง (อัปเดตรายการแชท: ลำดับ/ตัวอย่าง/ยังไม่อ่าน) */
  | { t: "chat"; room: string; at: number; preview: string | null; author: string; authorName: string | null; mine: boolean; count?: boolean }
  /** อ่านแล้ว (จากแท็บ/เครื่องอื่นของตัวเอง) */
  | { t: "read"; room: string; at: number }
  /** คำขอเพื่อนเข้า/ถูกตอบรับ/เพื่อนเปลี่ยน */
  | { t: "friends" }
  /** รายการห้อง/กลุ่ม/เซิร์ฟเวอร์เปลี่ยน (ถูกเพิ่ม/ลบ/ตั้งชื่อใหม่) */
  | { t: "rooms" }
  /** สายเข้า (1:1 หรือกลุ่ม) · end = จบ/รับจากเครื่องอื่น/หมดเวลา → หยุดเสียงเรียก */
  | { t: "call"; action: "ring"; room: string; callId: string; from: string; name: string | null; video: boolean; group: boolean }
  | { t: "call"; action: "end"; room: string; callId: string; reason: string }
  /** แชทแอดมิน AI (#esport-ai-admin): admin = แอดมินตอบ (ผู้ใช้) · user = มีเคสใหม่/ข้อความใหม่ (แอดมิน) */
  | { t: "support"; at: number; from: "admin" | "user" };

/** event ชั่วคราว (#typing-status): ส่งเฉพาะแท็บที่ต่ออยู่ ไม่เก็บ/ไม่มี seq/ไม่ sync ย้อนหลัง */
export type HubPulse = { t: "typing"; room: string; user: string; name: string | null; kind?: "voice" };

/** ตัวเลขยังไม่อ่าน (#esport-app-badge): รวม + ต่อห้อง */
export interface Badge {
  total: number;
  rooms: Record<string, number>;
}
export type HubServerMsg =
  | { t: "hello"; seq: number; badge: Badge }
  | { t: "ev"; seq: number; ev: HubEvent; badge: Badge }
  | { t: "sync"; seq: number; events: { seq: number; ev: HubEvent }[]; full: boolean; badge: Badge }
  | { t: "pulse"; ev: HubPulse }
  | { t: "pong" };

const KEEP = 200;
const PING = JSON.stringify({ t: "ping" });
const PONG = JSON.stringify({ t: "pong" });

export class UserHub extends DurableObject<Env> {
  private sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ev TEXT NOT NULL, at INTEGER NOT NULL)`);
    // ตัวเลขยังไม่อ่านต่อห้อง (#esport-app-badge) — นับเฉพาะ event ที่ผู้ส่งบอกว่านับ (DM/กลุ่ม/@แท็ก · ไม่ปิดเสียง)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS unread (room TEXT PRIMARY KEY, n INTEGER NOT NULL)`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  badge(): Badge {
    const rows = this.sql.exec<{ room: string; n: number }>("SELECT room, n FROM unread WHERE n > 0").toArray();
    const rooms: Record<string, number> = {};
    let total = 0;
    for (const r of rows) {
      rooms[r.room] = r.n;
      total += r.n;
    }
    return { total: Math.min(total, 999), rooms };
  }

  private seq(): number {
    return this.sql.exec<{ s: number | null }>("SELECT max(seq) AS s FROM events").toArray()[0]?.s ?? 0;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const userId = request.headers.get("x-eh-user");
    if (!userId) return new Response("bad request", { status: 400 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ away: request.headers.get("x-eh-away") === "1", at: Date.now() });
    server.send(JSON.stringify({ t: "hello", seq: this.seq(), badge: this.badge() } satisfies HubServerMsg));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let m: { t?: string; after?: number; hidden?: boolean };
    try {
      m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    // #arena-call-push: หน้าแอปซ่อน (จอดับ/สลับแอป) = ไม่นับว่า "เห็นอยู่" → สาย/ข้อความไป push แทน
    if (m.t === "vis") {
      ws.serializeAttachment({ away: !!m.hidden, at: Date.now() });
      return;
    }
    if (m.t === "sync") {
      const after = Number(m.after) || 0;
      const oldest = this.sql.exec<{ s: number | null }>("SELECT min(seq) AS s FROM events").toArray()[0]?.s ?? 0;
      const rows = this.sql.exec<{ seq: number; ev: string }>("SELECT seq, ev FROM events WHERE seq > ? ORDER BY seq LIMIT ?", after, KEEP).toArray();
      // พลาดเกินที่เก็บไว้ (หรือ seq เก่ากว่า event แรก) = ให้ client โหลดรายการใหม่ทั้งหมด
      const full = after > 0 && oldest > after + 1;
      ws.send(JSON.stringify({ t: "sync", seq: this.seq(), events: rows.map((r) => ({ seq: r.seq, ev: JSON.parse(r.ev) as HubEvent })), full, badge: this.badge() } satisfies HubServerMsg));
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "bye");
    } catch {
      // ปิดแล้ว
    }
  }

  /** ส่ง event ให้ทุกแท็บของผู้ใช้ · คืนจำนวนแท็บที่ออนไลน์ */
  async notify(ev: HubEvent): Promise<number> {
    if (ev.t === "chat" && ev.count) this.sql.exec("INSERT INTO unread (room, n) VALUES (?, 1) ON CONFLICT (room) DO UPDATE SET n = min(n + 1, 999)", ev.room);
    if (ev.t === "read") {
      // อ่านแล้วซ้ำ (ไม่มีอะไรค้าง) = ไม่ต้องส่ง event
      const had = this.sql.exec<{ n: number }>("SELECT n FROM unread WHERE room = ?", ev.room).toArray()[0]?.n ?? 0;
      if (!had) return this.visible();
      this.sql.exec("DELETE FROM unread WHERE room = ?", ev.room);
    }
    this.sql.exec("INSERT INTO events (ev, at) VALUES (?, ?)", JSON.stringify(ev), Date.now());
    const seq = this.seq();
    this.sql.exec("DELETE FROM events WHERE seq <= ?", seq - KEEP);
    const data = JSON.stringify({ t: "ev", seq, ev, badge: this.badge() } satisfies HubServerMsg);
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      try {
        ws.send(data);
      } catch {
        // socket ปิดแล้ว
      }
    }
    return this.visible();
  }

  /** event ชั่วคราว (#typing-status) — ไม่เขียน storage · แท็บที่ซ่อนอยู่ไม่ต้องได้ */
  async pulse(ev: HubPulse): Promise<void> {
    const data = JSON.stringify({ t: "pulse", ev } satisfies HubServerMsg);
    for (const ws of this.ctx.getWebSockets()) {
      if ((ws.deserializeAttachment() as { away?: boolean } | null)?.away) continue;
      try {
        ws.send(data);
      } catch {
        // socket ปิดแล้ว
      }
    }
  }

  /** จำนวนแท็บที่หน้าแสดงอยู่จริง (ไม่ซ่อน · ping ล่าสุดไม่เกิน 75 วิ) — 0 = ต้องส่ง push */
  async visible(): Promise<number> {
    const now = Date.now();
    let n = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const st = (ws.deserializeAttachment() ?? {}) as { away?: boolean; at?: number };
      if (st.away) continue;
      let ping = 0;
      try {
        ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      } catch {
        ping = 0;
      }
      if (now - Math.max(st.at ?? 0, ping) > 75_000) continue;
      n++;
    }
    return n;
  }

  /** ออกจากระบบ/ถูกระงับ = ตัดทุกแท็บ */
  async kick(reason = "session_ended"): Promise<number> {
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      try {
        ws.close(4003, reason);
      } catch {
        // ข้าม
      }
    }
    return sockets.length;
  }

  /** ตัวเลขยังไม่อ่านรวม (ใส่ใน push ให้ไอคอนแอปตรงกับในแอป) */
  async badgeTotal(): Promise<number> {
    return this.badge().total;
  }

  async online(): Promise<boolean> {
    return this.ctx.getWebSockets().length > 0;
  }
}
