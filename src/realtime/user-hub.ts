/**
 * UserHub (#esport-realtime): Durable Object 1 ตัว/ผู้ใช้ · WebSocket เส้นเดียวต่อแท็บ ทุกหน้าในแอป (Hibernation API)
 * - Worker ตรวจ session + บัญชี active ก่อนต่อ (header ตั้งโดย Worker) · ping ตอบอัตโนมัติไม่ปลุก DO (ไม่กินโควตา)
 * - ผู้ส่ง event (ChatRoom / services) เรียก RPC notify() — ส่งเฉพาะ event ของผู้ใช้คนนี้ (ผู้ส่งกรองสิทธิ์/บล็อกแล้ว)
 * - เก็บ event ล่าสุด 200 รายการ + seq: หลุดแล้วต่อใหม่ client ขอ sync after=<seq> ได้ส่วนที่พลาด · เกิน = full (โหลดรายการใหม่)
 * - kick(): ออกจากระบบ/ถูกระงับ/ถูกแบน = ตัดทุกแท็บ
 */
import { DurableObject } from "cloudflare:workers";
import type { Env } from "@/server/env";
import { SEARCH_QUOTA_HUB, SearchQuota, type Grant } from "./search-quota";
import { deliver, PUSH_BUDGET, type PushStats } from "@/server/services/push";
import { TEST_CALL_DELAY_MS, TEST_CALL_LIMIT, TEST_CALL_RING_MS, TEST_CALL_ROOM, TEST_CALL_WINDOW_MS, type TestCallStatus } from "@/server/services/test-call";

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
  | { t: "call"; action: "ring"; room: string; callId: string; from: string; name: string | null; avatar?: string | null; video: boolean; group: boolean }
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
  /** #live-location: แถบ "กำลังแชร์ตำแหน่ง" ของคนแชร์ ทุกหน้าทุกเครื่อง · null = ไม่ได้แชร์ · ไม่มีพิกัด */
  | { t: "live"; live: HubLive | null }
  | { t: "pong" };

export interface HubLive {
  id: string;
  room: string;
  name: string;
  left: number;
}

/** #msg-pin-star */
export type StarRef = { n: number; room: string; message_id: string; at: number };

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
    // #msg-pin-star: ข้อความที่เจ้าของ hub ติดดาว — เก็บแค่ห้อง + id + เวลา (ห้ามเก็บเนื้อหา)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS stars (n INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, message_id TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (room, message_id))`);
    // #live-location: กำลังแชร์ตำแหน่งสดในห้องไหน (ชุดเดียวต่อคน) · ไม่มีพิกัด
    this.sql.exec(`CREATE TABLE IF NOT EXISTS live (k INTEGER PRIMARY KEY CHECK (k = 1), id TEXT NOT NULL, uid TEXT NOT NULL, room TEXT NOT NULL, name TEXT NOT NULL, until INTEGER NOT NULL)`);
    // #call-push-fcm: สายทดสอบที่โทรหาตัวเอง (ผู้ใช้ของ hub นี้คนเดียว) · waiting → ringing → ended
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS test_calls (id TEXT PRIMARY KEY, uid TEXT NOT NULL, at INTEGER NOT NULL, ring_at INTEGER NOT NULL,
        state TEXT NOT NULL, devices INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, web INTEGER NOT NULL DEFAULT 0, fcm INTEGER NOT NULL DEFAULT 0,
        ended TEXT, answered_at INTEGER)`,
    );
    // #fcm-send-error-visible: รหัสข้อผิดพลาดของ FCM ของสายทดสอบ (JSON {รหัส: จำนวน}) · ตารางเดิมยังไม่มีคอลัมน์ = เพิ่ม (มีแล้ว = ข้าม)
    try {
      this.sql.exec("ALTER TABLE test_calls ADD COLUMN errors TEXT");
    } catch {
      /* มีคอลัมน์แล้ว */
    }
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
    // ไม่ได้แชร์ = บอก null ด้วย (เครื่องล้างจุดหมายที่ค้าง)
    const live = this.hubLive();
    if (live || this.env.LIVE_LOCATION_ENABLED === "1") server.send(JSON.stringify({ t: "live", live } satisfies HubServerMsg));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let m: { t?: string; after?: number; hidden?: boolean; id?: unknown; p?: unknown };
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
    // #live-location: เปิดหน้าอื่นอยู่ก็ส่งจุดใหม่ได้ → ห้องตรวจสิทธิ์และเก็บ (hub ไม่เก็บพิกัด)
    if (m.t === "live") {
      const l = this.liveRow();
      if (!l || l.id !== m.id) return ws.send(JSON.stringify({ t: "live", live: this.hubLive() } satisfies HubServerMsg));
      const now = Date.now();
      if (now - this.liveAt < 5_000) return; // กันยิงรัว (ห้องมีเพดานของตัวเองอีกชั้น)
      this.liveAt = now;
      const on = await this.env.CHAT_ROOM.get(this.env.CHAT_ROOM.idFromName(l.room)).liveUpdate(l.room, l.uid, l.id, m.p).catch(() => true);
      if (!on) await this.liveClear(l.id);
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

  // ═════════════════════ #live-location ═════════════════════

  private liveAt = 0;
  private liveRow() {
    return this.sql.exec<{ id: string; uid: string; room: string; name: string; until: number }>("SELECT * FROM live WHERE until > ?", Date.now()).toArray()[0] ?? null;
  }
  private hubLive(): HubLive | null {
    const l = this.liveRow();
    return l ? { id: l.id, room: l.room, name: l.name, left: l.until - Date.now() } : null;
  }
  private tellLive() {
    const data = JSON.stringify({ t: "live", live: this.hubLive() } satisfies HubServerMsg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        // socket ปิดแล้ว
      }
    }
  }
  /** ChatRoom จองก่อนเริ่ม · false = กำลังแชร์ชุดอื่นอยู่ */
  async liveSet(l: { id: string; uid: string; room: string; name: string; until: number }): Promise<boolean> {
    if (this.liveRow()) return false;
    this.sql.exec("INSERT OR REPLACE INTO live (k, id, uid, room, name, until) VALUES (1, ?, ?, ?, ?, ?)", l.id, l.uid, l.room, l.name, l.until);
    this.tellLive();
    return true;
  }
  async liveClear(id: string): Promise<void> {
    if (!this.sql.exec("SELECT 1 FROM live WHERE id = ?", id).toArray().length) return;
    this.sql.exec("DELETE FROM live");
    this.liveAt = 0;
    this.tellLive();
  }

  /** ออกจากระบบ/ถูกระงับ = ตัดทุกแท็บ + หยุดแชร์ตำแหน่งสด */
  async kick(reason = "session_ended"): Promise<number> {
    const l = this.liveRow();
    if (l) await this.env.CHAT_ROOM.get(this.env.CHAT_ROOM.idFromName(l.room)).liveStop(l.room, l.uid, l.id).catch(() => {});
    if (l) this.sql.exec("DELETE FROM live");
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
  // ═════════════════════ #msg-pin-star: ข้อความติดดาว (services/stars ตรวจสิทธิ์แล้ว) ═════════════════════

  /** false = ครบ max แล้ว · ติดซ้ำ = เหมือนเดิม */
  async starAdd(room: string, id: string, max: number): Promise<boolean> {
    if (this.sql.exec("SELECT 1 FROM stars WHERE room = ? AND message_id = ?", room, id).toArray().length) return true;
    if (this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM stars").one().n >= max) return false;
    this.sql.exec("INSERT INTO stars (room, message_id, at) VALUES (?, ?, ?)", room, id, Date.now());
    return true;
  }
  async starDrop(list: StarRef[]): Promise<void> {
    for (const s of list) this.sql.exec("DELETE FROM stars WHERE room = ? AND message_id = ?", s.room, s.message_id);
  }
  async starsIn(room: string): Promise<string[]> {
    return this.sql.exec<{ message_id: string }>("SELECT message_id FROM stars WHERE room = ?", room).toArray().map((r) => r.message_id);
  }
  /** ติดล่าสุดก่อน · before = n ของแถวสุดท้ายหน้าก่อน */
  async starList(before: number | null, limit: number): Promise<StarRef[]> {
    return this.sql.exec<StarRef>("SELECT n, room, message_id, at FROM stars WHERE n < ? ORDER BY n DESC LIMIT ?", before ?? Number.MAX_SAFE_INTEGER, limit).toArray();
  }
  async starClear(): Promise<void> {
    this.sql.exec("DELETE FROM stars");
  }

  // ═════════════════════ #call-push-fcm: ทดสอบสายเข้า (โทรหาตัวเอง) ═════════════════════

  /** เริ่มสายทดสอบ: ≤ 3 ครั้ง/10 นาที · ดังใน 10 วิ (alarm) · uid = เจ้าของ hub (Worker ตรวจ session แล้ว) */
  async startTestCall(uid: string): Promise<TestCallStatus | "rate_limited"> {
    const now = Date.now();
    this.sql.exec("DELETE FROM test_calls WHERE at < ?", now - 24 * 3600_000);
    const n = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM test_calls WHERE uid = ? AND at > ?", uid, now - TEST_CALL_WINDOW_MS).toArray()[0]?.n ?? 0;
    if (n >= TEST_CALL_LIMIT) return "rate_limited";
    const id = `test-${now.toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
    this.sql.exec("INSERT INTO test_calls (id, uid, at, ring_at, state) VALUES (?, ?, ?, ?, 'waiting')", id, uid, now, now + TEST_CALL_DELAY_MS);
    await this.armTestAlarm();
    return this.testCallStatus(uid, id)!;
  }

  /** ผลล่าสุด (หรือของ id) — ส่งถึงกี่เครื่อง */
  testCallStatus(uid: string, id?: string | null): TestCallStatus | null {
    const r = (
      id
        ? this.sql.exec<TestRow>("SELECT * FROM test_calls WHERE uid = ? AND id = ?", uid, id)
        : this.sql.exec<TestRow>("SELECT * FROM test_calls WHERE uid = ? ORDER BY at DESC LIMIT 1", uid)
    ).toArray()[0];
    if (!r) return null;
    return {
      id: r.id,
      state: r.state as TestCallStatus["state"],
      ring_at: r.ring_at,
      end_at: r.ring_at + TEST_CALL_RING_MS,
      devices: r.devices,
      sent: r.ok,
      web: r.web,
      fcm: r.fcm,
      ended: (r.ended as TestCallStatus["ended"]) ?? null,
      answered_at: r.answered_at,
      fcmErrors: parseErrors(r.errors),
      remaining: Math.max(0, TEST_CALL_LIMIT - (this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM test_calls WHERE uid = ? AND at > ?", uid, Date.now() - TEST_CALL_WINDOW_MS).toArray()[0]?.n ?? 0)),
    };
  }

  /** รับ (เปิดหน้าผล) / ปฏิเสธ จากแจ้งเตือนหรือแอป → call_end ไปทุกเครื่องให้หยุดดัง */
  async endTestCall(uid: string, id: string, reason: "answered" | "declined"): Promise<TestCallStatus | null> {
    const r = this.sql.exec<TestRow>("SELECT * FROM test_calls WHERE uid = ? AND id = ?", uid, id).toArray()[0];
    if (!r) return null;
    if (r.state !== "ended") {
      this.sql.exec("UPDATE test_calls SET state = 'ended', ended = ?, answered_at = ? WHERE id = ?", reason, reason === "answered" ? Date.now() : null, id);
      if (r.state === "ringing") await this.testCallEnd(r, reason);
      await this.armTestAlarm();
    } else if (reason === "answered" && !r.answered_at && r.ended !== "declined") {
      this.sql.exec("UPDATE test_calls SET answered_at = ? WHERE id = ?", Date.now(), id);
    }
    return this.testCallStatus(uid, id);
  }

  // ── #chat-search-cap: hub ชื่อ SEARCH_QUOTA_HUB เท่านั้น (ผู้ใช้จริงไม่มีตารางนี้) ──
  private quotaHub: SearchQuota | null = null;
  private quota(): SearchQuota {
    if (!this.ctx.id.equals(this.env.USER_HUB.idFromName(SEARCH_QUOTA_HUB))) throw new Error("forbidden");
    return (this.quotaHub ??= new SearchQuota(this.ctx.storage));
  }
  async searchReserve(user: string, want: number, min: number): Promise<Grant | null> {
    return this.quota().reserve(user, want, min);
  }
  async searchSettle(user: string, g: Grant, read: number): Promise<void> {
    this.quota().settle(user, g, read);
  }

  async alarm() {
    if (this.ctx.id.equals(this.env.USER_HUB.idFromName(SEARCH_QUOTA_HUB))) return this.quota().sweep();
    const now = Date.now();
    for (const r of this.sql.exec<TestRow>("SELECT * FROM test_calls WHERE state = 'waiting' AND ring_at <= ?", now + 100).toArray()) {
      const stats: PushStats = { web: 0, fcm: 0, ok: 0, errors: {} };
      await deliver(this.env, {
        users: [r.uid],
        title: "AaiixZ Chat",
        body: "📞",
        text: (L) => ({ title: L.callFrom.replace("{name}", L.testCaller), body: L.tap, answer: L.answer, decline: L.decline, caller: L.testCaller }),
        url: `/settings/notifications?testcall=${encodeURIComponent(r.id)}`,
        tag: `call-${r.id}`,
        kind: "call",
        call: { room: TEST_CALL_ROOM, id: r.id },
        urgent: true,
        ttl: TEST_CALL_RING_MS / 1000,
        from: { id: "test", name: "AaiixZ Chat", avatar: null },
        callKind: "audio",
        exp: r.ring_at + TEST_CALL_RING_MS,
        test: true,
        stats,
      }, PUSH_BUDGET, fetch, now);
      this.sql.exec("UPDATE test_calls SET state = 'ringing', devices = ?, ok = ?, web = ?, fcm = ?, errors = ? WHERE id = ?", stats.web + stats.fcm, stats.ok, stats.web, stats.fcm, JSON.stringify(stats.errors ?? {}), r.id);
    }
    for (const r of this.sql.exec<TestRow>("SELECT * FROM test_calls WHERE state = 'ringing' AND ring_at + ? <= ?", TEST_CALL_RING_MS, now + 100).toArray()) {
      this.sql.exec("UPDATE test_calls SET state = 'ended', ended = 'timeout' WHERE id = ?", r.id);
      await this.testCallEnd(r, "timeout");
    }
    await this.armTestAlarm();
  }

  private async testCallEnd(r: TestRow, reason: "answered" | "declined" | "timeout") {
    await deliver(this.env, {
      users: [r.uid],
      title: "AaiixZ Chat",
      body: reason === "answered" ? "✅" : "📵",
      text: (L) => (reason === "answered" ? { title: L.answered, body: L.testCaller } : { title: L.missedFrom.replace("{name}", L.testCaller), body: "📵" }),
      url: `/settings/notifications?testcall=${encodeURIComponent(r.id)}`,
      tag: `call-${r.id}`,
      kind: "call_end",
      ended: reason === "answered" ? "answered" : "missed",
      reason,
      urgent: true,
      ttl: 60,
      test: true,
    }).catch(() => 0);
  }

  private async armTestAlarm() {
    const next = this.sql.exec<{ t: number | null }>(
      "SELECT min(CASE WHEN state = 'waiting' THEN ring_at ELSE ring_at + ? END) AS t FROM test_calls WHERE state <> 'ended'",
      TEST_CALL_RING_MS,
    ).toArray()[0]?.t;
    if (next) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
  }

  async badgeTotal(): Promise<number> {
    return this.badge().total;
  }

  /** #chat-video-p2p: จองสิทธิ์ส่งวิดีโอ 1 ครั้งของวันนี้ (เจ้าของ hub = คนส่ง) · false = ครบแล้ว */
  async vidTake(day: string, max: number): Promise<boolean> {
    this.sql.exec("CREATE TABLE IF NOT EXISTS vid_day (day TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    this.sql.exec("DELETE FROM vid_day WHERE day <> ?", day);
    const n = this.sql.exec<{ n: number }>("SELECT n FROM vid_day WHERE day = ?", day).toArray()[0]?.n ?? 0;
    if (n >= max) return false;
    this.sql.exec("INSERT INTO vid_day (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1", day);
    return true;
  }

  async online(): Promise<boolean> {
    return this.ctx.getWebSockets().length > 0;
  }
}

type TestRow = { id: string; uid: string; at: number; ring_at: number; state: string; devices: number; ok: number; web: number; fcm: number; ended: string | null; answered_at: number | null; errors?: string | null };
/** JSON {รหัส: จำนวน} จากคอลัมน์ errors · รับเฉพาะรหัส A–Z 0-9 _ / a-z _ กับจำนวนเต็ม (ไม่เชื่อค่าในตาราง) */
function parseErrors(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(o)) if (/^[A-Za-z][A-Za-z0-9_]{1,39}$/.test(k) && Number.isInteger(v)) out[k] = v as number;
    return out;
  } catch {
    return {};
  }
}
