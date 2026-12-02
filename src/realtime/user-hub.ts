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
  | { t: "chat"; room: string; at: number; preview: string | null; author: string; authorName: string | null; mine: boolean }
  /** อ่านแล้ว (จากแท็บ/เครื่องอื่นของตัวเอง) */
  | { t: "read"; room: string; at: number }
  /** คำขอเพื่อนเข้า/ถูกตอบรับ/เพื่อนเปลี่ยน */
  | { t: "friends" }
  /** รายการห้อง/กลุ่ม/เซิร์ฟเวอร์เปลี่ยน (ถูกเพิ่ม/ลบ/ตั้งชื่อใหม่) */
  | { t: "rooms" }
  /** สายเข้า (1:1 หรือกลุ่ม) · end = จบ/รับจากเครื่องอื่น/หมดเวลา → หยุดเสียงเรียก */
  | { t: "call"; action: "ring"; room: string; callId: string; from: string; name: string | null; video: boolean; group: boolean }
  | { t: "call"; action: "end"; room: string; callId: string; reason: string };

export type HubServerMsg = { t: "hello"; seq: number } | { t: "ev"; seq: number; ev: HubEvent } | { t: "sync"; seq: number; events: { seq: number; ev: HubEvent }[]; full: boolean } | { t: "pong" };

const KEEP = 200;
const PING = JSON.stringify({ t: "ping" });
const PONG = JSON.stringify({ t: "pong" });

export class UserHub extends DurableObject<Env> {
  private sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, ev TEXT NOT NULL, at INTEGER NOT NULL)`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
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
    server.send(JSON.stringify({ t: "hello", seq: this.seq() } satisfies HubServerMsg));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let m: { t?: string; after?: number };
    try {
      m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    if (m.t === "sync") {
      const after = Number(m.after) || 0;
      const oldest = this.sql.exec<{ s: number | null }>("SELECT min(seq) AS s FROM events").toArray()[0]?.s ?? 0;
      const rows = this.sql.exec<{ seq: number; ev: string }>("SELECT seq, ev FROM events WHERE seq > ? ORDER BY seq LIMIT ?", after, KEEP).toArray();
      // พลาดเกินที่เก็บไว้ (หรือ seq เก่ากว่า event แรก) = ให้ client โหลดรายการใหม่ทั้งหมด
      const full = after > 0 && oldest > after + 1;
      ws.send(JSON.stringify({ t: "sync", seq: this.seq(), events: rows.map((r) => ({ seq: r.seq, ev: JSON.parse(r.ev) as HubEvent })), full } satisfies HubServerMsg));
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
    this.sql.exec("INSERT INTO events (ev, at) VALUES (?, ?)", JSON.stringify(ev), Date.now());
    const seq = this.seq();
    this.sql.exec("DELETE FROM events WHERE seq <= ?", seq - KEEP);
    const data = JSON.stringify({ t: "ev", seq, ev } satisfies HubServerMsg);
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      try {
        ws.send(data);
      } catch {
        // socket ปิดแล้ว
      }
    }
    return sockets.length;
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

  async online(): Promise<boolean> {
    return this.ctx.getWebSockets().length > 0;
  }
}
