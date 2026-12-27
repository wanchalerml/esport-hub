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
  return calls > 0 ? "background" : "";
}

/** เทสต์เท่านั้น */
export function resetBackLayers() {
  layers.length = 0;
  calls = 0;
}
