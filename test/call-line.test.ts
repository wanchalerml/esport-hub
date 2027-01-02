/** #call-stay: ที่เก็บสายเหนือหน้าห้อง — เปลี่ยนห้องแล้วสายเดิม · รับ socket เส้นเดิม · วางแล้วปิดหลัง call_mb · สายที่สอง */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ไฟล์เบราว์เซอร์ (มีชนิด DOM) → import ผ่านตัวแปร ไม่ให้ tsc ของเทสต์ดึงเข้ามา
const path = "../src/lib/call-line";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let L: any;
class FakeWS {
  static OPEN = 1;
  static CLOSING = 2;
  static made: FakeWS[] = [];
  readyState = 1;
  sent: { t: string; [k: string]: unknown }[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url = "") {
    FakeWS.made.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  got(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}
const room = "dm:a";
const mkSeat = (r: string) => ({ room: r, Comp: () => null, props: { u: {}, peerName: r }, sent: [] as unknown[], send(m: unknown) { this.sent.push(m); } });
/** จำลอง CallHost วาด DirectCall ของ line ปัจจุบัน */
const mount = () => {
  const l = L.getLine();
  const h = { start: vi.fn(), end: vi.fn(() => l.send({ t: "call", action: "hangup", callId: "c1" })), expand: vi.fn() };
  const got: unknown[] = [];
  l.handle.current = h;
  l.bus.addEventListener("msg", (e: Event) => got.push((e as unknown as { detail: unknown }).detail));
  L.lineReady(l.key);
  return { l, h, got };
};
const talk = () => {
  const s = mkSeat(room);
  L.seatIn(s);
  const m = mount();
  L.setBusy(m.l.key, true);
  m.l.held.current = "c1";
  return { s, ...m };
};
let win: EventTarget;
beforeEach(async () => {
  vi.useFakeTimers();
  FakeWS.made = [];
  win = new EventTarget();
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("location", { protocol: "https:", host: "x" });
  vi.stubGlobal("WebSocket", FakeWS);
  L = await import(/* @vite-ignore */ path);
  L.resetCallLine();
});
afterEach(() => {
  L.resetCallLine();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("สายอยู่ต่อเมื่อออกจากห้อง", () => {
  it("รับ socket เส้นเดิม ไม่ปิด ไม่เปิดใหม่ · ห้องอื่นไม่แย่งสาย · กลับมา = สายเดิม", () => {
    const { s, l, got } = talk();
    const ws = new FakeWS();
    expect(L.keep(room, ws, [])).toBe(true);
    L.seatOut(s);
    expect(ws.closed).toBe(false);
    expect(ws.sent).toContainEqual({ t: "vis", hidden: true });
    const other = mkSeat("dm:b");
    L.seatIn(other);
    expect(L.getLine().key).toBe(l.key);
    ws.got({ t: "call", action: "ice", callId: "c1" });
    ws.got({ t: "typing" }); // ไม่ใช่เรื่องของสาย
    expect(got).toEqual([{ t: "call", action: "ice", callId: "c1" }]);
    L.getLine().send({ t: "call", action: "ice" });
    expect(ws.sent.at(-1)).toEqual({ t: "call", action: "ice" });
    expect(other.sent).toEqual([]);
    L.seatOut(other);
    L.seatIn(mkSeat(room));
    expect(L.getLine().key).toBe(l.key);
    expect(L.onRoomSocket(room)).toBe(false);
    L.feed(room, { t: "call", action: "ice", callId: "c1" }); // ห้องได้ข้อความเดียวกันบนเส้นของแชท = ไม่ส่งซ้ำ
    expect(got).toHaveLength(1);
    expect(FakeWS.made).toHaveLength(1);
  });
  it("ไม่ได้โทร = ห้องปิด socket เองเหมือนเดิม", () => {
    const s = mkSeat(room);
    L.seatIn(s);
    expect(L.keep(room, new FakeWS(), [])).toBe(false);
    L.seatOut(s);
    expect(L.getLine()).toBeNull();
  });
  it("ส่งก่อนได้ socket (ห้องถอดแล้ว) = เก็บไว้ส่งตอนรับช่วง", () => {
    const { s, l } = talk();
    L.seatOut(s);
    l.send({ t: "call", action: "ice", n: 1 });
    const ws = new FakeWS();
    L.keep(room, ws, []);
    expect(ws.sent[0]).toEqual({ t: "call", action: "ice", n: 1 });
  });
  it("เน็ตหลุด = ต่อใหม่พร้อม hold ของสาย · วางตอนหลุด = ส่งทันทีที่ต่อได้", () => {
    const { s, l } = talk();
    const ws = new FakeWS();
    L.keep(room, ws, []);
    L.seatOut(s);
    ws.drop();
    vi.advanceTimersByTime(300);
    const next = FakeWS.made[1];
    expect(next.url).toContain("hold=c1");
    expect(next.url).toContain("away=1");
    next.readyState = 0;
    l.send({ t: "call", action: "hangup", callId: "c1" });
    expect(next.sent).toEqual([]);
    next.readyState = 1;
    next.onopen!();
    expect(next.sent[0]).toMatchObject({ action: "hangup" });
  });
  it("หมดสิทธิ์ในห้อง (4003) = สายจบ ไม่ต่อใหม่", () => {
    const { got } = talk();
    const ws = new FakeWS();
    L.keep(room, ws, []);
    ws.readyState = 3;
    ws.onclose!({ code: 4003 });
    expect(got).toEqual([{ t: "call", action: "end", callId: "c1", reason: "ended" }]);
    vi.advanceTimersByTime(5000);
    expect(FakeWS.made).toHaveLength(1);
  });
  it("วางจากหน้าอื่น: call_mb ยังออกบนเส้นเดิม แล้วจึงปิด · การ์ดสายจบหายเอง", () => {
    const { s, l } = talk();
    const ws = new FakeWS();
    L.keep(room, ws, []);
    L.seatOut(s);
    L.setBusy(l.key, false);
    vi.advanceTimersByTime(300);
    l.send({ t: "call_mb", mb: 1 });
    expect(ws.sent.at(-1)).toEqual({ t: "call_mb", mb: 1 });
    vi.advanceTimersByTime(400);
    expect(ws.closed).toBe(true);
    expect(L.getLine()).not.toBeNull();
    vi.advanceTimersByTime(L.ENDED_CARD_MS);
    expect(L.getLine()).toBeNull();
  });
  it("ปิดหน้าตอนอยู่หน้าอื่น = ส่งคำสั่งออกจากสายบนเส้นของสาย", () => {
    const { l } = talk();
    l.leave.current = () => ({ t: "call", action: "hangup", callId: "c1" });
    const ws = new FakeWS();
    L.keep(room, ws, []);
    win.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
    expect(ws.sent.at(-1)).toMatchObject({ action: "hangup" });
  });
});

describe("สายที่สอง", () => {
  it("โทรในห้องอื่นระหว่างสาย = ไม่ได้", () => {
    const { s } = talk();
    L.keep(room, new FakeWS(), []);
    L.seatOut(s);
    L.seatIn(mkSeat("dm:b"));
    expect(L.startCall("dm:b", false)).toBe(false);
    expect(L.busyElsewhere("dm:b")).toBe(true);
  });
  it("รับสายที่สองในห้องที่เปิดอยู่แล้ว: วางสายแรกบนเส้นของมัน · invite ที่เข้ามาก่อนไม่หาย · บอกให้รับทันที", () => {
    const { s, h } = talk();
    const ws = new FakeWS();
    L.keep(room, ws, []);
    L.seatOut(s);
    L.seatIn(mkSeat("dm:b"));
    L.feed("dm:b", { t: "call", action: "limits", x: 1 });
    L.feed("dm:b", { t: "call", action: "invite", callId: "c2" });
    L.release("c2");
    expect(h.end).toHaveBeenCalledOnce();
    expect(ws.sent.at(-1)).toMatchObject({ action: "hangup", callId: "c1" });
    expect(L.getLine().room).toBe("dm:b");
    const two = mount();
    expect(two.got).toEqual([{ t: "call", action: "invite", callId: "c2" }]);
    expect(L.takeWant("c2")).toBe(true);
    expect(L.takeWant("c2")).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(ws.closed).toBe(true);
  });
  it("invite ที่ถูกยกเลิกก่อนรับ = ไม่โผล่ทีหลัง", () => {
    talk();
    L.keep(room, new FakeWS(), []);
    L.seatIn(mkSeat("dm:b"));
    L.feed("dm:b", { t: "call", action: "invite", callId: "c2" });
    L.feed("dm:b", { t: "call", action: "end", callId: "c2", reason: "missed" });
    L.release(null);
    expect(mount().got).toEqual([]);
  });

  it("socket ยังไม่เปิด: โทรออกเก็บไว้ส่ง · วางก่อนส่ง = ถอนทั้งคู่ · วางสายเดิมที่หลุด = ยังเก็บ", () => {
    const q: unknown[] = [];
    const m = (action: string, callId = "c1") => ({ t: "call", action, callId });
    L.queueCall(q, m("invite"));
    L.queueCall(q, m("signal"));
    L.queueCall(q, { t: "typing" });
    expect(q).toEqual([m("invite")]);
    L.queueCall(q, m("hangup", "c0"));
    L.queueCall(q, m("hangup"));
    expect(q).toEqual([m("hangup", "c0")]);
    L.queueCall(q, m("decline", "c2"));
    expect(q).toHaveLength(2);
  });

  it("#call-answer-silent: กดรับตอนเน็ตหลุด = เก็บครั้งเดียว ตามด้วย SDP/ICE ตามลำดับ · วาง/สายอื่น = ทิ้ง ไม่รับย้อนหลัง", () => {
    const q: unknown[] = [];
    const m = (action: string, callId = "c1", data?: unknown) => ({ t: "call", action, callId, ...(data ? { data } : {}) });
    const sdp = m("signal", "c1", { sdp: { type: "offer", sdp: "v=0" } });
    const ice = m("signal", "c1", { candidate: null });
    for (const x of [m("answering"), m("accept"), m("accept"), sdp, ice, m("signal", "c1", { view: "off" })]) L.queueCall(q, x);
    expect(q).toEqual([m("answering"), m("accept"), sdp, ice]);
    L.queueCall(q, m("answering", "c2")); // รับสายใหม่ = ของสายเก่าทิ้ง
    expect(q).toEqual([m("answering", "c2")]);
    L.queueCall(q, m("accept", "c2"));
    L.queueCall(q, m("hangup", "c2"));
    expect(q).toEqual([m("hangup", "c2")]);
    const r: unknown[] = [];
    L.queueCall(r, m("accept", "c3"));
    L.queueCall(r, m("invite", "c4"));
    expect(r).toEqual([m("invite", "c4")]);
  });

  it("isCallError: error ของข้อความแชท (มี nonce / rate_limited) ไม่ใช่ของสาย", () => {
    expect(L.isCallError({ t: "error", code: "no_call" })).toBe(true);
    expect(L.isCallError({ t: "error", code: "call_not_allowed" })).toBe(true);
    expect(L.isCallError({ t: "error", code: "rate_limited", nonce: "n1" })).toBe(false);
    expect(L.isCallError({ t: "error", code: "rate_limited" })).toBe(false);
    expect(L.isCallError({ t: "error", code: "call_not_allowed", nonce: "n1" })).toBe(false);
  });
});
