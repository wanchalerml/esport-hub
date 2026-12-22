/**
 * #tuneup-chat-queries (#platform-tuneup Wave 1): index ของ migration 0055 ทำให้ query ที่เคยสแกนทั้งตารางอ่านเฉพาะแถวที่ตรง
 * วัด rows_read จริงของ D1 (workerd) บนข้อมูลจำลอง N บัญชี: มี index (หลัง) เทียบ DROP INDEX (ก่อน) ใน storage ของเทสต์นี้เท่านั้น
 */
import { env } from "cloudflare:test";
import { expect, it } from "vitest";

const N = 400;
const INDEXES = ["sessions_expires_idx", "traffic_end_idx", "servers_owner_idx", "invites_creator_idx", "lfg_author_idx", "dm_threads_creator_idx", "feedback_user_idx", "profiles_zone_playing_idx", "profiles_zone_onboarded_idx", "reports_reporter_idx"];
// query เดียวกับในโค้ด (oauth.ts · traffic.ts · safety/limits.ts · games.ts · reports.ts · privacy.ts · report-problem.ts)
const QUERIES: [string, string, unknown[]][] = [
  ["cron: ลบ session หมดอายุ", "DELETE FROM sessions WHERE expires_at < ?", [5]],
  ["cron: ลบ traffic ครบกำหนด", "DELETE FROM traffic_sessions WHERE coalesce(ended_at, last_seen_at) < ?", [5]],
  ["limits: เซิร์ฟเวอร์ต่อบัญชี", "SELECT count(*) AS n FROM servers WHERE owner_id = ? AND created_at > ?", ["u7", 0]],
  ["limits: ลิงก์เชิญต่อบัญชี", "SELECT count(*) AS n FROM invites WHERE created_by = ? AND created_at > ?", ["u7", 0]],
  ["limits: โพสต์หาทีมต่อบัญชี", "SELECT count(*) AS n FROM lfg_posts WHERE author_id = ? AND created_at > ?", ["u7", 0]],
  ["limits: กลุ่มต่อบัญชี", "SELECT count(*) AS n FROM dm_threads WHERE created_by = ? AND is_group = 1 AND created_at > ?", ["u7", 0]],
  ["limits: แจ้งปัญหาต่อบัญชี", "SELECT count(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?", ["u7", 0]],
  ["หน้าเกม: กำลังเล่นในโซน", "SELECT playing_game_id AS game_id, count(*) AS n FROM profiles WHERE country_zone = ? AND playing_game_id IS NOT NULL AND playing_since > ? GROUP BY playing_game_id", ["la", 0]],
  ["หน้าเกม: คนในโซน", "SELECT count(*) AS n FROM profiles WHERE country_zone = ? AND onboarded_at IS NOT NULL", ["la"]],
  ["รายการแจ้งของฉัน", "SELECT id, target_type, reason, status, created_at FROM reports WHERE reporter_id = ? ORDER BY created_at DESC", ["u7"]],
];

async function seed() {
  const ids = Array.from({ length: N }, (_, i) => `u${i}`);
  const s = (sql: string) => env.DB.prepare(sql);
  await env.DB.batch(ids.map((id) => s("INSERT INTO users (id, created_at) VALUES (?, 1)").bind(id)));
  await env.DB.batch([
    s("INSERT INTO profiles (id, created_at, updated_at, country_zone, onboarded_at) SELECT id, 1, 1, 'th', 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO servers (id, owner_id, name, country_zone, created_at) SELECT 's' || id, id, 'srv', 'th', 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO invites (code, server_id, created_by, created_at) SELECT 'c' || id, 's' || id, id, 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at, last_seen_at) SELECT 'h' || id, id, 'x', 1, 9999999999999, 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO traffic_sessions (id, user_id, session_ref, started_at, last_seen_at) SELECT 't' || id, id, 'r' || id, 9999999999999, 9999999999999 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO feedback (id, user_id, kind, message, created_at) SELECT 'f' || id, id, 'bug', 'xxxx', 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO lfg_posts (id, author_id, game_id, zone, created_at, expires_at) SELECT 'l' || u.id, u.id, (SELECT id FROM games LIMIT 1), 'th', 1, 2 FROM users u WHERE u.id LIKE 'u%'"),
    s("INSERT INTO dm_threads (id, created_by, is_group, created_at) SELECT 'd' || id, id, 1, 1 FROM users WHERE id LIKE 'u%'"),
    s("INSERT INTO reports (id, reporter_id, target_type, target_id, reason, created_at) SELECT 'r' || id, id, 'user', 'u1', 'spam', 1 FROM users WHERE id LIKE 'u%'"),
  ]);
}
const rowsRead = async () => {
  const out: number[] = [];
  for (const [, sql, args] of QUERIES) out.push((await env.DB.prepare(sql).bind(...args).run()).meta.rows_read ?? -1);
  return out;
};

it("0055: query ที่เคยสแกนทั้งตาราง อ่านแถวน้อยลงมาก (rows_read ก่อน/หลัง)", async () => {
  await seed();
  const after = await rowsRead();
  for (const i of INDEXES) await env.DB.prepare(`DROP INDEX ${i}`).run();
  const before = await rowsRead();
  console.log(`#tuneup-chat-queries rows_read (N=${N}):\n` + QUERIES.map(([name], i) => `${name}: ${before[i]} → ${after[i]}`).join("\n"));
  QUERIES.forEach(([name], i) => {
    expect(after[i], name).toBeLessThan(10);
    expect(before[i], name).toBeGreaterThanOrEqual(N);
  });
});

it("0055: เพิ่ม index อย่างเดียว ไม่แตะข้อมูล/คอลัมน์", async () => {
  const sql = (await import("../migrations/0055_tuneup_indexes.sql?raw")).default as string;
  const stmts = sql.split("\n").filter((l) => l.trim() && !l.startsWith("--"));
  expect(stmts.length).toBe(INDEXES.length);
  for (const l of stmts) expect(l).toMatch(/^CREATE INDEX IF NOT EXISTS \w+ ON \w+ \(.+\)( WHERE [\w ]+)?;$/);
});
