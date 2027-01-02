"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { REC_ASK_MS, type RecOp, type ServerMsg } from "@/realtime/protocol";
import type { UI } from "@/i18n/ui";
import { addRec, CallRecorder, canRecordCall, REC_MAX_MS, REC_WARN_MS, setRecording } from "./call-record";
import { reportClientError } from "./client-errors";
import { recBeep } from "./ring";

/** หน้าของอีกฝั่งไม่ตอบว่าเห็นคำขอภายในเท่านี้ = หน้ารุ่นเก่า (หรือไม่ได้เปิดอยู่) → ไม่ถือว่าอนุญาต */
const SEEN_MS = 5000;
/** E2E ย่นเวลา */
const t = (k: "__recAskMs" | "__recSeenMs" | "__recMaxMs", d: number) => (window as unknown as Record<string, number | undefined>)[k] ?? d;

export type RecUi =
  | { s: "off" }
  /** เราขออยู่ */
  | { s: "asking" }
  /** อีกฝั่งขอ */
  | { s: "asked" }
  /** mine = เราเป็นคนอัด · ending = กดหยุดแล้ว รอเซิร์ฟเวอร์ยืนยันว่าอีกฝั่งหยุดจริง */
  | { s: "on"; mine: boolean; at: number; ending: boolean };
const OFF: RecUi = { s: "off" };

/**
 * #call-record: ขั้นตอนขอ/ตอบ/อัดของสาย 1:1 — เริ่มอัดเมื่อเซิร์ฟเวอร์ส่ง on เท่านั้น
 * สัญญาณของเราหรืออีกฝั่งหลุด = หยุดอัดชั่วคราว (อีกฝั่งสั่งหยุดไม่ถึง) · ต่อกลับแล้วเซิร์ฟเวอร์ยืนยัน = อัดต่อไฟล์เดิม
 */
export function useCallRecord(o: {
  u: UI;
  bus: EventTarget;
  active: boolean;
  enabled: boolean;
  callId: RefObject<string | null>;
  peerName: string;
  peerId?: string;
  peerAway: boolean;
  sendWs: (m: unknown) => boolean | void;
  tracks: () => (MediaStreamTrack | undefined | null)[];
}) {
  const { bus, active, enabled } = o;
  const [ui, setUi] = useState<RecUi>(OFF);
  const uiRef = useRef<RecUi>(OFF);
  const set = (x: RecUi) => {
    uiRef.current = x;
    setUi(x);
  };
  const cur = useRef(o);
  cur.current = o;
  const ctx = useRef<AudioContext | null>(null);
  const rec = useRef<CallRecorder | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** socket ของเราหลุด = รอ on จากเซิร์ฟเวอร์ก่อนอัดต่อ */
  const unsure = useRef(false);
  const warned = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  const say = (s: string) => setNote(s.replace("{name}", cur.current.peerName));
  useEffect(() => {
    if (!note) return;
    const x = setTimeout(() => setNote(null), 8000);
    return () => clearTimeout(x);
  }, [note]);
  const send = (op: RecOp) => cur.current.sendWs({ t: "call", action: "rec", callId: cur.current.callId.current, op }) !== false;
  const clear = () => {
    for (const x of timers.current) clearTimeout(x);
    timers.current = [];
  };
  const freeCtx = () => {
    void ctx.current?.close().catch(() => {});
    ctx.current = null;
  };
  /** ปิดไฟล์ทันที แล้วเก็บเข้าถาด */
  const finish = () => {
    const r = rec.current;
    rec.current = null;
    setRecording(false);
    if (!r) return;
    const name = cur.current.peerName;
    void r.stop().then((x) => {
      if (x) addRec(x, name);
    });
  };
  /** จบสถานะทุกแบบของเครื่องนี้ */
  const reset = () => {
    clear();
    finish();
    freeCtx();
    if (uiRef.current.s === "on") recBeep(false);
    if (uiRef.current.s !== "off") set(OFF);
  };
  const resetRef = useRef(reset);
  resetRef.current = reset;

  const begin = () => {
    const c = ctx.current;
    ctx.current = null;
    if (!c) return false;
    const r = new CallRecorder(c);
    try {
      r.sync(cur.current.tracks());
      r.start(() => stop());
    } catch {
      reportClientError({ area: "call", code: "rec_start_failed" });
      void r.stop();
      return false;
    }
    rec.current = r;
    setRecording(true);
    return true;
  };

  useEffect(() => {
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t !== "call" || m.action !== "rec" || m.callId !== cur.current.callId.current) return;
      const now = uiRef.current;
      const U = cur.current.u.callRec;
      if (m.op === "ask") {
        if (now.s !== "off") return;
        set({ s: "asked" });
        send("seen");
        timers.current.push(setTimeout(() => answerRef.current(false), t("__recAskMs", REC_ASK_MS)));
      } else if (m.op === "seen") {
        if (now.s !== "asking") return;
        clear();
        timers.current.push(
          setTimeout(() => {
            if (uiRef.current.s !== "asking") return;
            send("stop");
            resetRef.current();
            say(U.denied);
          }, t("__recAskMs", REC_ASK_MS) + 3000),
        );
      } else if (m.op === "deny" || m.op === "no") {
        if (now.s !== "asking") return;
        resetRef.current();
        say(m.op === "deny" ? U.denied : U.no);
      } else if (m.op === "on") {
        unsure.current = false;
        if (now.s === "on") {
          if (now.ending) send("stop"); // กดหยุดตอนสัญญาณหลุด → ส่งซ้ำ
          return;
        }
        clear();
        const mine = now.s === "asking" || (now.s === "off" && m.by !== cur.current.peerId);
        if (mine && (now.s !== "asking" || !begin())) {
          // ไม่ได้ขอจากหน้านี้ (โหลดใหม่) หรือเครื่องเปิดตัวอัดไม่ได้ = ไม่มีใครอัดจริง → บอกทั้งสองฝั่งว่าหยุด
          send("stop");
          resetRef.current();
          if (now.s === "asking") say(U.failed);
          return;
        }
        warned.current = false;
        recBeep(true);
        set({ s: "on", mine, at: Date.now(), ending: false });
      } else if (m.op === "off") {
        const was = now.s;
        const mine = now.s === "on" && now.mine;
        resetRef.current();
        if (was === "on") say(mine ? U.kept : U.stopped);
      }
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  }, [bus]); // eslint-disable-line react-hooks/exhaustive-deps

  // สายจบ/หลุด/ออกจากหน้า = ปิดไฟล์
  useEffect(() => {
    if (active) return;
    resetRef.current();
    setNote(null);
  }, [active]);
  useEffect(() => () => resetRef.current(), []);

  const answer = (yes: boolean) => {
    if (uiRef.current.s !== "asked") return;
    clear();
    send(yes ? "allow" : "deny");
    if (!yes) set(OFF);
    else timers.current.push(setTimeout(() => uiRef.current.s === "asked" && set(OFF), 5000)); // เซิร์ฟเวอร์ไม่ยืนยัน = ไม่เริ่ม
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;

  const ask = useCallback(() => {
    if (uiRef.current.s !== "off") return;
    if (cur.current.peerAway) return say(cur.current.u.callRec.old);
    try {
      ctx.current = new AudioContext(); // ในจังหวะแตะ
      void ctx.current.resume().catch(() => {});
    } catch {
      return say(cur.current.u.callRec.failed);
    }
    if (!send("ask")) {
      freeCtx();
      return say(cur.current.u.callRec.failed);
    }
    setNote(null);
    set({ s: "asking" });
    timers.current.push(
      setTimeout(() => {
        if (uiRef.current.s !== "asking") return;
        send("stop");
        resetRef.current();
        say(cur.current.u.callRec.old);
      }, t("__recSeenMs", SEEN_MS)),
    );
  }, []);

  /** ฝั่งไหนก็หยุดได้ทันที · เราเป็นคนอัด = ปิดไฟล์เดี๋ยวนี้ ไม่รอเซิร์ฟเวอร์ */
  const stop = () => {
    const now = uiRef.current;
    send("stop"); // หลุดอยู่ = ส่งซ้ำใน tick
    if (now.s === "asking") return reset();
    if (now.s !== "on") return;
    if (now.mine) finish();
    set({ ...now, ending: true });
  };

  // ทุกวินาทีระหว่างอัด: ไมค์/เสียงที่เปลี่ยน · สัญญาณ · เพดานเวลา
  const on = ui.s === "on";
  useEffect(() => {
    if (!on) return;
    let n = 0;
    const tick = setInterval(() => {
      const now = uiRef.current;
      if (now.s !== "on") return;
      const up = ++n % 2 ? true : cur.current.sendWs({ t: "ping" }) !== false;
      if (!up) unsure.current = true;
      if (now.ending) {
        if (up) send("stop");
        return;
      }
      const r = rec.current;
      if (!r) return;
      r.sync(cur.current.tracks());
      r.pause(unsure.current || cur.current.peerAway);
      const left = t("__recMaxMs", REC_MAX_MS) - r.elapsed;
      if (left <= 0) return stop();
      if (left <= REC_WARN_MS && !warned.current) {
        warned.current = true;
        say(cur.current.u.callRec.soon);
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  const [able, setAble] = useState(false);
  useEffect(() => setAble(enabled && canRecordCall()), [enabled]);
  return { ui, note, clearNote: () => setNote(null), able: able && active, ask, stop, answer, sync: () => rec.current?.sync(cur.current.tracks()), end: () => resetRef.current() };
}
