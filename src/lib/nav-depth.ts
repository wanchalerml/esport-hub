/**
 * นับการเปลี่ยนหน้าภายในแอป (#esport-responsive) — ปุ่ม ← ใช้ history.back() เมื่อมาจากหน้าในแอป
 * เพื่อให้ปุ่ม back ของ Android / ปัดกลับ iOS / ← ในแอป ตรงกัน (ไม่ซ้อนประวัติวนกลับไปห้องเดิม)
 */
let depth = 0;
let last: string | null = null;

export function trackPath(path: string) {
  if (last !== null && path !== last) depth++;
  last = path;
}

export function popDepth(): boolean {
  if (depth <= 0) return false;
  depth--;
  return true;
}
