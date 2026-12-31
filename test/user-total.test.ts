/** #user-total-api (issue #243): GET /chat/api/public/user-total — ยอดรวมอย่างเดียว · หักบัญชีทดสอบ · เก็บ 1 ชม. · D1 พัง = 503 */
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { PREVIEW_ACCOUNTS } from "../src/server/auth/preview-login";
import { REVIEWER_DEFAULT_EMAILS } from "../src/server/auth/reviewer-emails";
import { REVIEWER_FRIEND } from "../src/server/auth/reviewer-login";
import type { Env } from "../src/server/env";
import { USER_TOTAL_RETRY_MS, USER_TOTAL_TIMEOUT_MS, USER_TOTAL_TTL_MS, userTotal } from "../src/server/services/user-total";

const URL_ = "https://example.com/chat/api/public/user-total";
const E = env as unknown as Env;
const addUser = async (email: string | null) => {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES (?, ?, 1, ?)").bind(id, email, Date.now()).run();
  return id;
};
/** D1 ที่นับจำนวน query · mode: ปกติ / พัง / ค้าง */
function spyEnv(mode: "ok" | "broken" | "hang" = "ok") {
  const s = { reads: 0 };
  const DB = {
    prepare(sql: string) {
      s.reads++;
      if (mode === "broken") throw new Error("D1_ERROR");
      if (mode === "hang") return { bind: () => ({ first: () => new Promise(() => {}) }) };
      return env.DB.prepare(sql);
    },
  } as unknown as D1Database;
  return { s, env: { ...E, DB } as Env };
}
// แต่ละเทสต์เลื่อนเวลาไป > 1 ชม. → ผลเก่าหมดอายุเอง
let clock = Date.now() + 10 * USER_TOTAL_TTL_MS;
const later = () => (clock += 3 * USER_TOTAL_TTL_MS);
let gone: string;

beforeAll(async () => {
  for (const e of ["a@x.test", "b@x.test", null]) await addUser(e);
  gone = await addUser("gone@x.test");
  for (const e of [...REVIEWER_DEFAULT_EMAILS, REVIEWER_FRIEND.email, ...PREVIEW_ACCOUNTS.map((a) => a.email), "custom-review@x.test"]) await addUser(e);
});

describe("#user-total-api", () => {
  it("ทางเข้า: ไม่ต้องล็อกอิน · มีแค่ total + as_of · ไม่ตั้ง cookie · cookie ปลอมไม่มีผล · ต้นทางอื่นไม่ได้ CORS", async () => {
    const r = await SELF.fetch(URL_, { headers: { Cookie: "__Host-eh_sid=bogus", Origin: "https://evil.example" } });
    expect(r.status).toBe(200);
    expect(r.headers.get("Set-Cookie")).toBeNull();
    expect(r.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const b = (await r.json()) as Record<string, unknown>;
    expect(Object.keys(b).sort()).toEqual(["as_of", "total"]);
    expect(b.total).toBe(5); // a, b, ไม่มีอีเมล, gone, custom-review
    expect(new Date(b.as_of as string).toISOString()).toBe(b.as_of);
    expect((await SELF.fetch(URL_, { method: "POST", headers: { Origin: "https://example.com" } })).status).toBe(404);
  });

  it("หักบัญชีผู้ตรวจ (ค่าเริ่ม + REVIEWER_EMAILS) และบัญชีทดสอบ · บัญชีที่ลบแล้วไม่นับ", async () => {
    const custom = { ...E, REVIEWER_EMAILS: "Custom-Review@x.test" } as Env;
    expect((await userTotal(custom, later())).total).toBe(4);
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(gone).run();
    expect((await userTotal(custom, later())).total).toBe(3);
  });

  it("เรียกซ้ำ/พร้อมกันใน 1 ชั่วโมง = อ่าน D1 ครั้งเดียว · ครบ 1 ชั่วโมงอ่านใหม่", async () => {
    const { s, env: e } = spyEnv();
    const t = later();
    const all = await Promise.all(Array.from({ length: 20 }, () => userTotal(e, t)));
    expect(new Set(all.map((v) => JSON.stringify(v))).size).toBe(1);
    await userTotal(e, t + USER_TOTAL_TTL_MS - 1);
    expect(s.reads).toBe(1);
    await userTotal(e, t + USER_TOTAL_TTL_MS);
    expect(s.reads).toBe(2);
    clock = t + USER_TOTAL_TTL_MS;
  });

  it("D1 พัง = 503 ไม่คืน 0 · ยิงถี่ตอนพังไม่ถาม D1 ซ้ำใน 15 วิ · หายแล้วกลับมาเอง", async () => {
    const { s, env: e } = spyEnv("broken");
    const t = later();
    await expect(userTotal(e, t)).rejects.toMatchObject({ status: 503, code: "user_total_unavailable" });
    await expect(userTotal(e, t + USER_TOTAL_RETRY_MS - 1)).rejects.toMatchObject({ status: 503 });
    expect(s.reads).toBe(1);
    expect((await userTotal(E, t + USER_TOTAL_RETRY_MS)).total).toBe(4);
  });

  it("D1 ค้าง = 503 ภายในเวลาที่กำหนด", async () => {
    const start = Date.now();
    await expect(userTotal(spyEnv("hang").env, later())).rejects.toMatchObject({ status: 503 });
    expect(Date.now() - start).toBeLessThan(USER_TOTAL_TIMEOUT_MS + 1500);
  });
});
