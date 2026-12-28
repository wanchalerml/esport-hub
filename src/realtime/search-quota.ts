/**
 * #chat-search-cap: โควตาแถวที่การค้นหาอ่านได้ต่อวัน (UTC) — รวมทั้งระบบ + ต่อคน (รวมทุกห้อง)
 * เหตุผล: DO ฟรีอ่านได้ 5 ล้านแถว/วันทั้งระบบ · การค้นหาใช้หมด = แชททุกห้องอ่านไม่ได้จนรีเซ็ต
 * นับที่ DO กลางตัวเดียว (UserHub ชื่อ SEARCH_QUOTA_HUB) → จองก่อนสแกน/คืนส่วนที่ไม่ใช้ ทำทีละคำขอ ไม่มีช่องให้ค้นพร้อมกันหลายห้องทะลุ
 *  - ไม่ใช้ D1: จอง + คืน = เขียน 2 ครั้งต่อการค้น · ไม่เพิ่มคลาส DO ใหม่: migration ของ DO ทำให้ rollback ย้อนข้ามไม่ได้
 * เก็บแค่ วัน + ผู้ใช้ + จำนวนแถว (ไม่มีคำค้น/ห้อง) · ลบเองเมื่อข้ามวัน
 */
export const SEARCH_QUOTA_HUB = "quota:search"; // ไม่ชนผู้ใช้จริง (id = uuid)
export const SEARCH_TOTAL_ROWS = 1_500_000;
export const SEARCH_USER_ROWS = 200_000;
const DAY_MS = 86_400_000;

export interface Grant {
  day: string;
  rows: number;
}
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

export class SearchQuota {
  constructor(private storage: DurableObjectStorage) {
    storage.sql.exec("CREATE TABLE IF NOT EXISTS search_quota (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID");
  }
  /** who = '' = รวมทั้งระบบ */
  private used(day: string, who: string): number {
    return this.storage.sql.exec<{ n: number }>("SELECT n FROM search_quota WHERE day = ? AND who = ?", day, who).toArray()[0]?.n ?? 0;
  }
  private add(day: string, who: string, n: number) {
    this.storage.sql.exec("INSERT INTO search_quota (day, who, n) VALUES (?1, ?2, max(0, ?3)) ON CONFLICT (day, who) DO UPDATE SET n = max(0, n + ?3)", day, who, n);
  }
  /** จอง ≤ want แถว · เหลือน้อยกว่า min = null (ครบเพดาน) */
  async reserve(user: string, want: number, min: number, now = Date.now()): Promise<Grant | null> {
    const day = dayOf(now);
    const rows = Math.min(want, SEARCH_TOTAL_ROWS - this.used(day, ""), SEARCH_USER_ROWS - this.used(day, user));
    if (rows < min) return null;
    this.add(day, "", rows);
    this.add(day, user, rows);
    if ((await this.storage.getAlarm()) === null) await this.arm(now);
    return { day, rows };
  }
  /** สแกนจบ: เหลือเท่าที่อ่านจริง · ไม่มาถึง (DO ห้องล้มกลางทาง) = ยังนับเต็มที่จอง (ปลอดภัยกว่า) */
  settle(user: string, g: Grant, read: number) {
    const back = Math.max(0, read) - g.rows;
    if (!back || !this.used(g.day, user)) return; // ข้ามวันแล้วถูกลบ = ไม่ต้องคืน
    this.add(g.day, "", back);
    this.add(g.day, user, back);
  }
  /** alarm เที่ยงคืน UTC: ลบของวันก่อน · ยังมีของวันนี้ = ตั้งรอบถัดไป */
  async sweep(now = Date.now()) {
    this.storage.sql.exec("DELETE FROM search_quota WHERE day < ?", dayOf(now));
    if (this.storage.sql.exec("SELECT 1 FROM search_quota LIMIT 1").toArray().length) await this.arm(now);
  }
  private arm(now: number) {
    return this.storage.setAlarm((Math.floor(now / DAY_MS) + 1) * DAY_MS + 1000);
  }
}
