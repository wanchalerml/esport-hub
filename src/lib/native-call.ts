/**
 * #call-native-state (issue #197 PR B): บอกแอป Android ว่าอยู่ในสาย → แอปเปิดบริการเบื้องหน้า (foreground service)
 * กันเสียงหายตอนจอดับ · แอปกดวางจากแจ้งเตือน → ส่ง event "arena-call-hangup" กลับมา
 * ไม่มี window.ArenaAndroid.callState (APK เก่า/เว็บ) = ไม่ทำอะไร
 * Android ห้ามเริ่มใช้ไมค์ใน foreground service จากพื้นหลัง → ส่ง active เฉพาะตอนหน้าแสดงอยู่ (ซ่อน = รอจนกลับมา)
 */
type Bridge = { callState?: (json: string) => void };
export type NativeCallState = { state: "active" | "ended"; video: boolean };

let sent: string | null = null;
let waiting: NativeCallState | null = null;

const bridge = (): Bridge | undefined => (globalThis as { ArenaAndroid?: Bridge }).ArenaAndroid;

function push(s: NativeCallState) {
  const key = s.state === "ended" ? "ended" : `active:${s.video}`;
  if (key === sent) return;
  // ended ส่งเฉพาะหลังเคยส่ง active (ไม่ส่งตอนเปิดหน้าครั้งแรก)
  if (s.state === "ended" && sent === null) return;
  sent = key;
  try {
    bridge()?.callState?.(JSON.stringify(s));
  } catch {
    // แอปตอบผิดพลาด = ไม่กระทบสาย
  }
}

function onVisible() {
  if (document.visibilityState !== "visible" || !waiting) return;
  const s = waiting;
  waiting = null;
  document.removeEventListener("visibilitychange", onVisible);
  push(s);
}

/** อยู่ในสาย (ได้ไมค์แล้ว) = active · เปิด/ปิดกล้องกลางสาย = ส่งใหม่ · จบทุกทาง = ended */
export function nativeCallState(state: "active" | "ended", video = false) {
  if (typeof document === "undefined") return;
  if (state === "active" && document.visibilityState !== "visible") {
    waiting = { state, video };
    document.addEventListener("visibilitychange", onVisible);
    return;
  }
  waiting = null;
  document.removeEventListener("visibilitychange", onVisible);
  push({ state, video });
}

/** แอปกดวางจากแจ้งเตือน (window "arena-call-hangup") */
export function onNativeHangup(fn: () => void): () => void {
  window.addEventListener("arena-call-hangup", fn);
  return () => window.removeEventListener("arena-call-hangup", fn);
}

/** สำหรับเทสต์ */
export function resetNativeCall() {
  sent = null;
  waiting = null;
}
