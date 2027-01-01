/**
 * #call-stay (issue #231 PR 2): สาย 1:1 อยู่เหนือหน้าห้อง — เปลี่ยนหน้าในแชทแล้วสายไม่หลุด
 * - "line" = สายที่ CallHost (layout ราก) วาด DirectCall ให้ · "seat" = ห้อง 1:1 ที่เปิดอยู่ตอนนี้
 * - อยู่ในห้องของสาย = สัญญาณวิ่งบน socket ของห้องตามเดิม · ออกจากห้องระหว่างสาย = keep() รับ socket **เส้นเดิม** มาถือต่อจนวาง
 *   (ไม่ปิด/เปิดใหม่ อีกฝั่งจึงไม่เห็น "กำลังเชื่อมต่อใหม่") · กลับเข้าห้อง = ห้องเปิด socket ของแชทเอง สายใช้เส้นเดิมต่อ
 * - ลำดับวาง: hangup บนเส้นที่สายถือ → ปิด RTC/ไมค์ → call_mb → ปิด socket ของสาย
 * ไฟล์นี้ไม่มี React และไม่ import DirectCall (ห้องส่ง component มาให้) → หน้าอื่นไม่ต้องโหลดโค้ดของสาย
 */
import type { ComponentType } from "react";
import type { ServerMsg } from "@/realtime/protocol";
import type { UI } from "@/i18n/ui";

export interface CallHandle {
  start(video: boolean): void;
  /** วางสาย (ส่ง hangup/decline แล้วปิด) — ใช้ตอนรับสายอื่นแทน */
  end(): void;
  expand(): void;
}
export interface SeatProps {
  u: UI;
  peerName: string;
  peerAvatar?: string | null;
  peerId?: string;
  shotSrc?: (key: string) => string;
}
export interface Seat {
  room: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Comp: ComponentType<any>;
  props: SeatProps;
  /** ส่งบน socket ของห้อง (ห้องเก็บคำสั่งวางไว้เองตอนหลุด) · false = socket ยังไม่เปิด (เข้าคิวถ้าเป็นคำสั่งที่ต้องไม่หาย) */
  send(m: unknown): boolean | void;
}
export interface Line {
  key: number;
  room: string;
  Comp: Seat["Comp"];
  props: SeatProps;
  bus: EventTarget;
  busy: boolean;
  leave: { current: (() => unknown) | null };
  held: { current: string | null };
  handle: { current: CallHandle | null };
  send(m: unknown): boolean | void;
}
type Inner = Line & { seat: Seat | null; own: CallSocket | null; closing: CallSocket | null; ready: boolean; pending: ServerMsg[]; queue: unknown[]; onReady: (() => void) | null };

/** สายจบตอนอยู่หน้าอื่น = การ์ด "สายจบ" ค้างให้อ่านเท่านี้ */
export const ENDED_CARD_MS = 6000;
const PING_MS = 25_000;
const CALL_MB_MS = 600;
const GIVE_UP_MS = 30_000;

let line: Inner | null = null;
let seat: Seat | null = null;
let stash: ServerMsg[] = [];
let want: string | null = null;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
let keys = 0;
const subs = new Set<() => void>();

const emit = () => {
  for (const f of [...subs]) f();
};
/** เปลี่ยนตัวอ้างอิงเพื่อให้ useSyncExternalStore วาดใหม่ */
let view: Line | null = null;
const changed = () => {
  view = line ? { ...line } : null;
  emit();
};
export function subscribeLine(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export const getLine = (): Line | null => view;

function newLine(s: Seat): Inner {
  const l: Inner = {
    key: ++keys,
    room: s.room,
    Comp: s.Comp,
    props: s.props,
    bus: new EventTarget(),
    busy: false,
    leave: { current: null },
    held: { current: null },
    handle: { current: null },
    seat: s,
    own: null,
    closing: null,
    ready: false,
    pending: [],
    queue: [],
    onReady: null,
    send(m) {
      if (l.own) return l.own.send(m);
      if (l.seat) return l.seat.send(m);
      if (l.closing) return l.closing.send(m);
      if (l.busy) l.queue.push(m); // ระหว่างเปลี่ยนหน้า (ห้องถอดแล้ว ยังไม่ได้รับ socket มา)
      return false;
    },
  };
  return l;
}
function setLine(s: Seat | null) {
  clearTimeout(settleTimer);
  line = s ? newLine(s) : null;
  if (line && stash.length && s) line.pending.push(...stash.splice(0));
  stash = [];
}

/** ห้อง 1:1 เปิด */
export function seatIn(s: Seat): void {
  seat = s;
  stash = [];
  if (line?.room === s.room) {
    line.seat = s;
    line.props = s.props;
    clearTimeout(settleTimer);
  } else if (!line?.busy) setLine(s);
  changed();
}
/** ข้อมูลของห้องเปลี่ยน (ชื่อ/รูปคู่สาย) */
export function seatUpdate(s: Seat, props: SeatProps): void {
  s.props = props;
  if (line?.seat !== s) return;
  line.props = props;
  changed();
}
/** ห้อง 1:1 ปิด · ไม่ได้คุยอยู่ = จบเหมือนเดิม · คุยอยู่ = สายอยู่ต่อ (รอ keep) */
export function seatOut(s: Seat): void {
  if (seat === s) seat = null;
  if (line?.seat !== s) return;
  line.seat = null;
  if (!line.busy) setLine(null);
  changed();
}
/** ห้องกำลังจะปิด socket: อยู่ในสายของห้องนี้ = สายรับไปถือ (true = ห้องห้ามปิด/ห้ามส่งวาง) */
export function keep(room: string, ws: WebSocket | null, queue: unknown[]): boolean {
  if (!line || line.room !== room || !line.busy || line.own) return false;
  const l = line;
  l.own = new CallSocket(room, () => l.held.current, (m) => dispatch(l, m), () => l.leave.current?.(), ws, [...queue, ...l.queue.splice(0)]);
  return true;
}
/** สายของห้องนี้ใช้ socket ของห้องอยู่ไหม (true = ห้องห้ามปิดตอนอยู่พื้นหลัง และต้องส่งวางตอนปิดหน้า) */
export const onRoomSocket = (room: string): boolean => !!line && line.room === room && line.busy && !line.own;
export const heldIn = (room: string): string | null => (line?.room === room ? line.held.current : null);
export const takeLeave = (room: string): unknown => (onRoomSocket(room) ? line!.leave.current?.() : null);
/** กำลังโทร 1:1 อยู่ (โทรออก/สายเข้า/คุย) */
export const callBusy = (): boolean => !!line?.busy;
export const busyElsewhere = (room: string): boolean => !!line?.busy && line.room !== room;

/** error ของสาย · ที่มี nonce = ของข้อความแชท (เช่น rate_limited) ต้องไม่จบสาย */
export function isCallError(m: ServerMsg): boolean {
  return m.t === "error" && !m.nonce && /^(call_|peer_|no_call)/.test(m.code);
}
/** ข้อความโทร/ข้อความแชทจาก socket ของห้อง 1:1 → สายของห้องนั้น */
export function feed(room: string, m: ServerMsg): void {
  if (line?.room === room) {
    if (!line.own) dispatch(line, m); // สายถือ socket เอง = ได้ข้อความจากเส้นนั้นแล้ว ไม่ส่งซ้ำ
    return;
  }
  if (m.t !== "call" || seat?.room !== room) return;
  if (m.action === "invite" || m.action === "limits") {
    stash = m.action === "invite" ? [m] : [...stash, m];
    if (!line?.busy) {
      setLine(seat);
      changed();
    }
  } else stash = stash.filter((x) => !("callId" in x) || !("callId" in m) || x.callId !== m.callId);
}
function dispatch(l: Inner, m: ServerMsg) {
  if (!l.ready) l.pending.push(m);
  else l.bus.dispatchEvent(new CustomEvent("msg", { detail: m }));
}
/** DirectCall ของสายนี้ขึ้นจอแล้ว (ฟัง bus แล้ว) */
export function lineReady(key: number): void {
  if (!line || line.key !== key || line.ready) return;
  const l = line;
  l.ready = true;
  for (const m of l.pending.splice(0)) dispatch(l, m);
  l.onReady?.();
  l.onReady = null;
}
export function setBusy(key: number, busy: boolean): void {
  if (!line || line.key !== key || line.busy === busy) return;
  const l = line;
  l.busy = busy;
  if (busy) clearTimeout(settleTimer);
  else {
    // call_mb ส่งหลังวาง 300 ms → ปิดเส้นหลังจากนั้น
    if (l.own) {
      l.closing = l.own;
      l.own = null;
      l.closing.finish();
    }
    if (l.seat === null) settleTimer = setTimeout(settle, ENDED_CARD_MS);
  }
  changed();
}
function settle() {
  if (!line || line.busy || line.seat) return;
  setLine(seat);
  changed();
}
/** ปุ่มโทรในห้อง · false = ติดสายห้องอื่นอยู่ */
export function startCall(room: string, video: boolean): boolean {
  if (busyElsewhere(room)) return false;
  if (line?.room !== room) {
    if (seat?.room !== room) return true;
    setLine(seat);
    changed();
  }
  const l = line!;
  if (l.handle.current) l.handle.current.start(video);
  else l.onReady = () => l.handle.current?.start(video);
  return true;
}
/** รับสายอื่นแทน: วางสายนี้ก่อน แล้วคืนที่ให้ห้องที่เปิดอยู่ · callId = สายที่จะรับ (ห้องนั้นเปิดอยู่แล้ว = รับทันที) */
export function release(callId: string | null): void {
  want = callId;
  const l = line;
  if (l?.busy) {
    l.handle.current?.end();
    if (l.own) {
      l.closing = l.own;
      l.own = null;
      l.closing.finish();
    }
  }
  setLine(seat);
  changed();
}
export function takeWant(callId: string): boolean {
  if (want !== callId) return false;
  want = null;
  return true;
}

/**
 * socket ยังไม่เปิด (เพิ่งเข้าห้อง/เน็ตหลุด): คำสั่งที่ต้องไม่หาย = เก็บเข้าคิว ส่งทันทีที่ต่อได้
 * - โทรออก: ไม่เก็บ = ผู้โทรได้ยินเสียงรอสายแต่อีกฝั่งไม่ดังเลย · วางก่อนที่โทรออกจะถูกส่ง = ถอนออก ไม่ส่งทั้งคู่ (อีกฝั่งไม่ดังแล้วหาย)
 * - รับสาย (#call-answer-silent): กดรับตอนเน็ตหลุด = เก็บ answering/accept (อย่างละครั้ง) แล้วตามด้วย SDP/ICE ตามลำดับ ·
 *   วางหรือเริ่มสายอื่น = ทิ้งของสายเดิม ไม่รับย้อนหลัง · สัญญาณชั่วขณะ (ดูภาพ/กล้อง/พื้นหลัง) ไม่เก็บ
 */
type Queued = { t?: string; action?: string; callId?: string; data?: { sdp?: unknown; candidate?: unknown } };
const isAnswer = (x: Queued) => x.action === "answering" || x.action === "accept" || x.action === "signal";
export function queueCall(q: unknown[], m: unknown): void {
  const c = m as Queued;
  if (c.t !== "call") return;
  const drop = (f: (x: Queued) => boolean) => q.splice(0, q.length, ...q.filter((x) => !f(x as Queued)));
  if (c.action === "signal") {
    if (c.data?.sdp || c.data?.candidate !== undefined) q.push(m);
  } else if (c.action === "answering" || c.action === "accept") {
    drop((x) => isAnswer(x) && (x.callId !== c.callId || x.action === c.action));
    q.push(m);
  } else if (c.action === "invite") {
    drop((x) => isAnswer(x) && x.callId !== c.callId);
    q.push(m);
  } else if (c.action === "hangup" || c.action === "decline") {
    drop((x) => isAnswer(x) && x.callId === c.callId);
    const i = q.findIndex((x) => (x as Queued).action === "invite" && (x as Queued).callId === c.callId);
    if (i >= 0) q.splice(i, 1);
    else q.push(m);
  }
}

/** socket ของสายตอนไม่ได้อยู่ในห้อง — กติกาเดียวกับหน้าห้อง (#call-bg-keep): หลุด = ต่อใหม่เร็วพร้อม hold · วางตอนหลุด = ส่งทันทีที่ต่อได้ */
class CallSocket {
  private done = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pinger: ReturnType<typeof setInterval> | undefined;
  private delay = 300;
  private ending = 0;
  constructor(
    private room: string,
    private hold: () => string | null,
    private onMsg: (m: ServerMsg) => void,
    private leave: () => unknown,
    private ws: WebSocket | null,
    private queue: unknown[],
  ) {
    window.addEventListener("pagehide", this.hide);
    window.addEventListener("online", this.wake);
    window.addEventListener("pageshow", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    if (ws && ws.readyState <= WebSocket.OPEN) {
      this.bind(ws);
      if (ws.readyState === WebSocket.OPEN) this.opened(ws);
    } else this.open();
  }
  send(m: unknown): boolean {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(m));
      return true;
    }
    queueCall(this.queue, m);
    return false;
  }
  finish() {
    this.ending = Date.now();
    setTimeout(this.tryClose, CALL_MB_MS);
  }
  private tryClose = () => {
    if (this.done) return;
    if (this.queue.length && Date.now() - this.ending < GIVE_UP_MS) return void setTimeout(this.tryClose, 1000);
    this.done = true;
    clearTimeout(this.retry);
    clearInterval(this.pinger);
    window.removeEventListener("pagehide", this.hide);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("pageshow", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.ws?.close();
  };
  private open() {
    clearTimeout(this.retry);
    // away=1: ไม่ได้ดูห้องนี้อยู่ → ข้อความใหม่ของห้องยังแจ้งเตือนตามปกติ
    const q = new URLSearchParams({ hold: this.hold() ?? "-", v: "0", cl: "1", away: "1" });
    const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/chat/api/rt/${encodeURIComponent(this.room)}?${q}`);
    this.ws = s;
    this.bind(s);
  }
  private bind(s: WebSocket) {
    s.onopen = () => this.opened(s);
    s.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === "message" || m.t === "call" || isCallError(m)) this.onMsg(m);
    };
    s.onclose = (e) => {
      if (this.ws !== s) return;
      clearInterval(this.pinger);
      if (this.done) return;
      const id = this.hold();
      if (e.code === 4003) {
        // หมดสิทธิ์ในห้อง (เช่น ถูกบล็อก) = สายจบ
        if (id) this.onMsg({ t: "call", action: "end", callId: id, reason: "ended" } as ServerMsg);
        return;
      }
      this.retry = setTimeout(() => this.open(), this.delay);
      this.delay = Math.min(this.delay * 2, 2000);
    };
  }
  private opened(s: WebSocket) {
    this.delay = 300;
    for (const m of this.queue.splice(0)) s.send(JSON.stringify(m));
    s.send(JSON.stringify({ t: "vis", hidden: true }));
    clearInterval(this.pinger);
    this.pinger = setInterval(() => {
      if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ t: "ping" }));
    }, PING_MS);
  }
  private wake = () => {
    if (this.done || document.visibilityState === "hidden") return;
    if (!this.ws || this.ws.readyState >= WebSocket.CLOSING) this.open();
  };
  private hide = (e: PageTransitionEvent) => {
    if (e.persisted) return;
    const m = this.leave();
    if (m && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  };
}

/** เทสต์เท่านั้น */
export function resetCallLine() {
  clearTimeout(settleTimer);
  line = null;
  seat = null;
  stash = [];
  want = null;
  view = null;
}
