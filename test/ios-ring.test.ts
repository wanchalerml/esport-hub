/** #ios-call-sound (issue #233): iOS พัก AudioContext เมื่อแอปไปพื้นหลัง → กลับมาแล้วเสียงเรียกเข้า/ข้อความต้องดัง ไม่ต้องโหลดหน้าใหม่ */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Mode = "ok" | "hang" | "reject";
let made: FakeCtx[] = [];
let mode: Mode = "ok";
let born = "suspended";
let sounds: number[] = [];
const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 };
class FakeCtx {
  state = born;
  currentTime = 0;
  destination = {};
  mode: Mode | null = null;
  constructor() {
    made.push(this);
  }
  resume() {
    const m = this.mode ?? mode;
    if (m === "hang") return new Promise<void>(() => {});
    if (m === "reject") return Promise.reject(new Error("no"));
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createGain = () => ({ gain: param, connect() {} });
  createOscillator = () => {
    const o = { type: "", frequency: { value: 0 }, connect() {}, stop() {}, start: () => void (this.state === "running" && sounds.push(o.frequency.value)) };
    return o;
  };
}
const g = globalThis as unknown as Record<string, unknown>;
let doc: EventTarget & { visibilityState: string; title: string };
type Ring = { unlockAudio(): void; startRinging(flash?: string): boolean; stopRinging(): void; messageBlip(): void };
let ring: Ring;
/** EventTarget ของ workerd ไม่รับ capture (เบราว์เซอร์รับ) */
class Target extends EventTarget {
  addEventListener(t: string, f: (e: Event) => void) {
    super.addEventListener(t, f);
  }
}
const RING = "../src/lib/ring.ts"; // ไม่ให้ tsc ของเทสต์ (ไม่มีชนิด DOM) ตามเข้าไฟล์ฝั่งเบราว์เซอร์
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const tap = (type = "pointerup") => (g.window as EventTarget).dispatchEvent(new Event(type));
const vis = (v: string) => {
  doc.visibilityState = v;
  doc.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  [made, sounds, mode, born] = [[], [], "ok", "suspended"];
  doc = Object.assign(new Target(), { visibilityState: "visible", title: "" });
  vi.stubGlobal("window", Object.assign(new Target(), { AudioContext: FakeCtx }));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  vi.stubGlobal("navigator", {});
  ring = (await import(/* @vite-ignore */ RING)) as Ring;
  ring.unlockAudio();
});
afterEach(() => {
  ring.stopRinging();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("เสียงหลังแอปกลับจากพื้นหลัง", () => {
  for (const state of ["suspended", "interrupted"])
    it(`ถูกพัก (${state}) แล้วสายเข้า = ปลุกแล้วดัง · ข้อความเข้าก็ดัง`, async () => {
      tap();
      await tick();
      made[0].state = state;
      ring.startRinging();
      await tick(10);
      expect(sounds).toEqual([880, 1318.5]);
      ring.stopRinging();
      made[0].state = state;
      sounds = [];
      ring.messageBlip();
      await tick(10);
      expect(sounds).toEqual([1046.5]);
      expect(made).toHaveLength(1);
    });

  it("กลับมาหน้าแอป = ปลุกเองก่อนมีเสียง · ซ่อนอยู่ = ไม่ปลุก · ยังไม่เคยใช้เสียง = ไม่สร้างอะไร", async () => {
    vis("visible");
    await tick();
    expect(made).toHaveLength(0);
    tap();
    await tick();
    made[0].state = "interrupted";
    vis("hidden");
    await tick();
    expect(made[0].state).toBe("interrupted");
    vis("visible");
    await tick();
    expect(made[0].state).toBe("running");
  });

  for (const m of ["hang", "reject"] as const)
    it(`ปลุกไม่ขึ้น (${m}) = สร้าง context ใหม่ · ตัวใหม่ก็ไม่ขึ้น = การแตะครั้งถัดไปสร้างใหม่แล้วดัง`, async () => {
      tap();
      await tick();
      Object.assign(made[0], { state: "interrupted", mode: m });
      vis("visible");
      await tick(900);
      expect(made).toHaveLength(2);
      expect(made[0].state).toBe("closed");
      expect(made[1].state).toBe("running");
      Object.assign(made[1], { state: "interrupted" });
      mode = m;
      vis("visible");
      await tick(2000);
      const n = made.length;
      mode = "ok";
      tap("touchend");
      await tick();
      expect(made.length).toBe(n + 1);
      ring.startRinging();
      await tick(10);
      expect(sounds).toEqual([880, 1318.5]);
    });

  it("Safari: pointerdown ยังไม่นับเป็นการแตะ → ยกนิ้วแล้วต้องปลดล็อกได้ · running แล้วแตะอีก = ไม่ทำอะไร", async () => {
    mode = "reject";
    tap("pointerdown");
    await tick(900);
    mode = "ok";
    tap("touchend");
    await tick();
    expect(made.map((c) => c.state)).toEqual(["running"]);
    const spy = vi.spyOn(made[0], "resume");
    tap("click");
    expect(spy).not.toHaveBeenCalled();
  });

  it("วางสายไปแล้วระหว่างรอปลุก = ไม่ดังย้อนหลัง · ปลุกช้าเกิน = ข้าม", async () => {
    tap();
    await tick();
    Object.assign(made[0], { state: "interrupted", mode: "hang" });
    ring.startRinging();
    await tick(100);
    ring.stopRinging();
    await tick(3000);
    expect(sounds).toEqual([]);
  });
});
