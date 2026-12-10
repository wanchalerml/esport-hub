/**
 * นับการเปลี่ยนหน้าภายในแอป (#esport-responsive) — ปุ่ม ← ใช้ history.back() เมื่อมาจากหน้าในแอป
 * เพื่อให้ปุ่ม back ของ Android / ปัดกลับ iOS / ← ในแอป ตรงกัน (ไม่ซ้อนประวัติวนกลับไปห้องเดิม)
 */
let depth = 0;
let last: string | null = null;

/**
 * path เดียวกันที่เข้ารหัสต่างกัน (dm:… กับ dm%3A… · Firefox/usePathname คืนไม่เหมือนกันระหว่าง hydrate กับหลังนำทาง)
 * = หน้าเดิม ห้ามนับ — เดิมนับเพิ่ม → ปุ่ม ← เรียก router.back() แล้วค้างที่ห้องเดิม (#e2e-timing-fix)
 */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    try {
      return decodeURIComponent(p).replace(/\/+$/, "") || "/";
    } catch {
      return p;
    }
  };
  return norm(a) === norm(b);
}

export function trackPath(path: string) {
  if (last !== null && !samePath(path, last)) depth++;
  last = path;
}

/** เทสต์เท่านั้น */
export function resetNavDepth() {
  depth = 0;
  last = null;
}

export function popDepth(): boolean {
  if (depth <= 0) return false;
  depth--;
  return true;
}
