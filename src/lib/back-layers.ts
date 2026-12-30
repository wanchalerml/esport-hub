/**
 * ปุ่มย้อนกลับ (#photo-viewer ข้อ 2 · ฝั่งแอป arena-superapp #app-back)
 * แอป Android เรียก window.__arenaBack() ตอนผู้ใช้กดปุ่มย้อนกลับของเครื่อง:
 * - มีรูป/แผ่นเปิดอยู่ → ปิดตัวบนสุด แล้วคืน "handled"
 * - อยู่ในสาย → คืน "background" (แอปพับไปพื้นหลัง · ห้ามวางสาย)
 * - นอกนั้น → "" (แอปทำตามปกติ เช่น ย้อนหน้า/ออก)
 */
export type BackResult = "handled" | "background" | "";

type Layer = { id: number; close: () => boolean };
const layers: Layer[] = [];
let seq = 0;
let calls = 0;
/** #call-stay: อยู่ในสายแต่เปิดหน้าอื่นอยู่ = ย้อนหน้าได้ตามปกติ (ห้องของสาย = แอปพับเหมือนเดิม) */
let callAway: (() => boolean) | null = null;
export function setCallAway(fn: (() => boolean) | null) {
  callAway = fn;
}

/** ลงทะเบียนตัวปิด (คืน true ถ้าปิดอะไรไปจริง) · ตัวที่ลงทีหลัง = บนสุด · คืนฟังก์ชันถอน */
export function pushLayer(close: () => boolean): () => void {
  const id = ++seq;
  layers.push({ id, close });
  return () => {
    const i = layers.findIndex((l) => l.id === id);
    if (i >= 0) layers.splice(i, 1);
  };
}

/** อยู่ในสาย (โทร 1:1 · ห้องเสียง · สายผู้ช่วย) · คืนฟังก์ชันตอนออกจากสาย */
export function markInCall(): () => void {
  calls++;
  let done = false;
  return () => {
    if (!done) calls--;
    done = true;
  };
}

export function arenaBack(): BackResult {
  for (let i = layers.length - 1; i >= 0; i--) if (layers[i].close()) return "handled";
  return calls > 0 && !callAway?.() ? "background" : "";
}

/**
 * สายเข้า (#photo-viewer-fix1): หน้าดูรูป/ดูจอแชร์ทับทั้งหน้า (z-index 1000 · Fullscreen API อยู่ชั้นบนสุดของเบราว์เซอร์)
 * → สายเข้ามาเมื่อไร ตัวดูทุกตัวต้องปิดตัวเอง ให้จอรับสายอยู่บนสุด · ปิดตัวดูจอแชร์ไม่ตัดสายเดิม
 */
const CALL_RING = "arena:call-ring";
// ไฟล์นี้ใช้ทั้งในเบราว์เซอร์และเทสต์ (workerd ไม่มี window) → ใช้ globalThis ที่เป็น EventTarget
const bus = () => globalThis as unknown as EventTarget;
export function announceIncomingCall() {
  bus().dispatchEvent(new Event(CALL_RING));
}
export function onIncomingCall(fn: () => void): () => void {
  bus().addEventListener(CALL_RING, fn);
  return () => bus().removeEventListener(CALL_RING, fn);
}

/** ขั้น history ที่ตัวทับกำลังถอย (history.back() ทำงานแบบ async) · ต้องรอให้จบก่อนเปลี่ยนหน้า ไม่งั้น back ไปดึงหน้าที่เพิ่งเปิดทิ้ง */
let pendingBack: Promise<void> | null = null;
export function trackBack(p: Promise<void>) {
  const mine = p.finally(() => {
    if (pendingBack === mine) pendingBack = null;
  });
  pendingBack = mine;
}
export function backPending(): boolean {
  return pendingBack !== null;
}
export function backSettled(): Promise<void> {
  return pendingBack ?? Promise.resolve();
}

/** เทสต์เท่านั้น */
export function resetBackLayers() {
  layers.length = 0;
  calls = 0;
  callAway = null;
  pendingBack = null;
}
