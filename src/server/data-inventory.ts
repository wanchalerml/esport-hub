/**
 * #data-inventory (Kelvin ac5 15 ธ.ค. 20:12 ไอเดีย 2+3): รายการ "ข้อมูลที่เราเก็บ" สร้างจาก migrations (โครงสร้างอย่างเดียว ไม่มีข้อมูลผู้ใช้)
 * - parseMigrations: อ่าน CREATE TABLE / ALTER TABLE ADD COLUMN / DROP TABLE / RENAME ตามลำดับไฟล์ → ตาราง + คอลัมน์ปัจจุบัน
 * - กติกา (#data-time-rule): ตารางที่มีคอลัมน์ผู้ใช้ (user_id ฯลฯ) + คอลัมน์เวลา (*_at) ต้องประกาศในไฟล์ migration ว่าเก็บเวลาแบบไหน + เหตุผล
 *     -- @time <ตาราง>: exact · <เหตุผลที่ต้องเก็บเวลาจริง>
 *     -- @time <ตาราง>: thai-day · <ปัดเป็นเที่ยงคืนไทย เก็บแค่วัน>
 *   ตารางที่มีก่อนกติกา = LEGACY_TIME_TABLES (ยังไม่ได้ทบทวน · ประกาศเพิ่มทีหลังได้ด้วยบรรทัด @time ใน migration ใหม่)
 * - ไฟล์ที่หน้าแอดมินใช้ = data-inventory.gen.ts (สร้างด้วย `pnpm data:inventory` · test ตรวจว่าตรงกับ migrations เสมอ)
 * ฟังก์ชันล้วน ไม่แตะฐานข้อมูล · ใช้ได้ทั้ง Node (สคริปต์) และ workerd (test)
 */

export type TimeMode = "exact" | "thai-day";
export interface InventoryTable {
  name: string;
  /** migration ที่สร้างตาราง */
  file: string;
  columns: string[];
  /** คอลัมน์ที่ชี้ตัวผู้ใช้ */
  userCols: string[];
  /** คอลัมน์เวลา (*_at) */
  timeCols: string[];
  /** ประกาศ @time ล่าสุด (null = ไม่ได้ประกาศ) */
  time: { mode: TimeMode; why: string; file: string } | null;
  legacy: boolean;
}

/** คอลัมน์ที่ถือว่าชี้ตัวผู้ใช้ */
export const USER_COLS = /^(user_id|.+_user_id|author_id|reporter_id|owner_id|actor_id|target_id)$/;
export const TIME_COL = /_at$/;

/** ตารางที่มี user + เวลา ก่อนกติกา #data-time-rule (15 ธ.ค. 2569) — ห้ามเพิ่มชื่อใหม่ลงรายการนี้ (ตารางใหม่ต้องประกาศ @time) */
export const LEGACY_TIME_TABLES: readonly string[] = [
  "auth_accounts", "sessions", "app_admins", "servers", "members", "dm_members", "read_states", "reports", "parental_consents",
  "favorite_games", "lfg_posts", "lfg_joins", "server_bans", "mod_log", "media_tokens", "traffic_sessions", "admin_audit",
  "data_requests", "legal_acceptances", "feedback", "room_history", "friend_links", "room_follows", "avatars", "game_handles",
  "push_subscriptions", "push_prefs", "chat_mutes", "support_threads", "support_messages", "ai_assistant_prefs", "ai_memory",
  "ai_media", "chat_pins", "composer_usage", "feedback_followups", "stt_pair_consent", "stt_pairs", "stt_lab_drafts",
  "fcm_tokens", "test_call_results",
];

function splitCols(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((c) => c && !/^(PRIMARY|UNIQUE|FOREIGN|CHECK|CONSTRAINT)\b/i.test(c)).map((c) => c.split(/\s+/)[0].replace(/["`]/g, ""));
}

/** files: ชื่อไฟล์ (เช่น "0001_init.sql") → เนื้อ SQL · เรียงตามชื่อไฟล์ */
export function parseMigrations(files: Record<string, string>): InventoryTable[] {
  const tables = new Map<string, InventoryTable>();
  const decl = new Map<string, InventoryTable["time"]>();
  for (const file of Object.keys(files).sort()) {
    const raw = files[file];
    for (const m of raw.matchAll(/--\s*@time\s+(\w+)\s*:\s*(exact|thai-day)\s*·\s*(.+)$/gm)) decl.set(m[1], { mode: m[2] as TimeMode, why: m[3].trim(), file });
    const sql = raw.replace(/--[^\n]*/g, "");
    const ops = [
      ...[...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([\s\S]*?)\)\s*(?:WITHOUT ROWID\s*)?;/gi)].map((m) => ({ at: m.index ?? 0, run: () => tables.set(m[1], { name: m[1], file, columns: splitCols(m[2]), userCols: [], timeCols: [], time: null, legacy: false }) })),
      ...[...sql.matchAll(/ALTER TABLE (\w+) ADD COLUMN (\w+)/gi)].map((m) => ({ at: m.index ?? 0, run: () => tables.get(m[1])?.columns.push(m[2]) })),
      ...[...sql.matchAll(/DROP TABLE (?:IF EXISTS )?(\w+)/gi)].map((m) => ({ at: m.index ?? 0, run: () => tables.delete(m[1]) })),
      ...[...sql.matchAll(/ALTER TABLE (\w+) RENAME TO (\w+)/gi)].map((m) => ({
        at: m.index ?? 0,
        run: () => {
          const t = tables.get(m[1]);
          if (!t) return;
          tables.delete(m[1]);
          tables.set(m[2], { ...t, name: m[2] });
        },
      })),
    ].sort((a, b) => a.at - b.at);
    for (const op of ops) op.run();
  }
  return [...tables.values()]
    .map((t) => ({ ...t, userCols: t.columns.filter((c) => USER_COLS.test(c)), timeCols: t.columns.filter((c) => TIME_COL.test(c)), time: decl.get(t.name) ?? null, legacy: LEGACY_TIME_TABLES.includes(t.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** ตารางที่ผิดกติกา: มี user + เวลา แต่ไม่ได้ประกาศ @time และไม่อยู่ในรายการเดิม */
export function undeclaredTimeTables(inv: InventoryTable[]): string[] {
  return inv.filter((t) => t.userCols.length && t.timeCols.length && !t.time && !t.legacy).map((t) => t.name);
}
