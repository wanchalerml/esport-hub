/**
 * #links-tap-outside: ลิงก์ในข้อความ → เปิดปลายทางจริงในหน้าใหม่ (เลิกใช้หน้า /out)
 * - เฉพาะ http/https · โดเมนที่ใช้ตัวอักษรหลอกตาแสดงแบบ punycode (xn--…) ทั้งในข้อความและในคำถาม
 * - มี user:pass@ หน้าโดเมน (ทำให้ดูเหมือนเว็บอื่น) = ถามก่อนเสมอ แม้มาจากเพื่อน
 */
export type ExtLink = { href: string; host: string; label: string; tricky: boolean };

export function extLink(raw: string): ExtLink | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const tricky = !!(u.username || u.password);
  const typed = raw.match(/^https?:\/\/(?:[^/?#@]*@)?([^/?#]*)/i)?.[1] ?? "";
  const label = /[^\x00-\x7f]/.test(typed) ? raw.replace(typed, () => u.host) : raw;
  return { href: u.href, host: u.host, label, tricky };
}

/** แอป Android รุ่นที่มีสะพาน openLink (เปิดใน Chrome) · เปิดแล้ว = true · ไม่มี/พลาด = false → เบราว์เซอร์เปิดหน้าใหม่ตามปกติ */
export function openInApp(href: string): boolean {
  const app = (globalThis as { ArenaAndroid?: { openLink?: (url: string) => unknown } }).ArenaAndroid;
  if (!app?.openLink) return false;
  try {
    return app.openLink(href) !== false;
  } catch {
    return false;
  }
}
