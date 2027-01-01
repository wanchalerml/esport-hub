/**
 * #e2e-account-cleanup: SQL กับ D1 ของเซิร์ฟเวอร์ e2e ในเครื่อง/CI เท่านั้น (.e2e/d1 · wrangler --local)
 * ไม่มีทางแตะ D1 จริง: บังคับ --local + --persist-to .e2e/d1 + config wrangler.local.jsonc · เจอ --remote = โยน error
 */
import { execFileSync } from "node:child_process";

const ARGS = ["wrangler", "d1", "execute", "esport-hub", "--local", "--config", "wrangler.local.jsonc", "--persist-to", ".e2e/d1", "--json"];

export function localSql<T = Record<string, unknown>>(sql: string): T[][] {
  const args = [...ARGS, "--command", sql];
  if (args.includes("--remote") || !args.includes("--local")) throw new Error("e2e local-d1: ห้ามแตะ D1 remote");
  // หลาย worker เขียนไฟล์ฐานเดียวกันพร้อมกัน = SQLITE_BUSY (คำสั่งนั้นไม่ได้เขียนเลย) → ลองใหม่เฉพาะเหตุนี้
  let out = "";
  for (let i = 0; ; i++) {
    try {
      out = execFileSync("npx", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      break;
    } catch (e) {
      if (i >= 4 || !/SQLITE_BUSY/.test(String((e as { stdout?: unknown }).stdout))) throw e;
    }
  }
  return (JSON.parse(out) as { results: T[] }[]).map((r) => r.results);
}

/** บัญชีทดสอบของ e2e: อีเมล @example.com (สมัครผ่านลิงก์อีเมล) + บัญชีทดสอบ preview (@preview.invalid) */
export const E2E_USERS = "SELECT id FROM users WHERE email LIKE '%@example.com' OR email LIKE '%@preview.invalid'";

/**
 * #chat-simple: ห้องเซิร์ฟเวอร์ที่มีมาก่อน (API สร้าง/เข้าร่วมปิดแล้ว = 410) → ใส่แถวแบบเดียวกับ createServer() ลง D1 ในเครื่อง
 * คืน id ของเซิร์ฟเวอร์และห้อง general
 */
export function oldServer(name: string, zone: string, owner: string, members: string[] = []): { id: string; channel: string } {
  const id = crypto.randomUUID();
  const ch = crypto.randomUUID();
  const now = Date.now();
  const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
  localSql(
    [
      `INSERT INTO servers (id, owner_id, name, country_zone, is_discoverable, created_at) VALUES (${q(id)}, ${q(owner)}, ${q(name)}, ${q(zone)}, 0, ${now})`,
      `INSERT INTO roles (id, server_id, key, name, position, created_at) VALUES ${[["owner", "Owner"], ["admin", "Admin"], ["member", "Member"]].map(([k, n], i) => `(${q(crypto.randomUUID())}, ${q(id)}, ${q(k)}, ${q(n)}, ${i}, ${now})`).join(", ")}`,
      `INSERT INTO members (server_id, user_id, role, joined_at) VALUES ${[owner, ...members].map((u, i) => `(${q(id)}, ${q(u)}, ${i ? "'member'" : "'owner'"}, ${now})`).join(", ")}`,
      `INSERT INTO channels (id, server_id, name, position, created_at) VALUES (${q(ch)}, ${q(id)}, 'general', 0, ${now})`,
    ].join("; "),
  );
  return { id, channel: `channel:${ch}` };
}
