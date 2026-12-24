/**
 * #chat-pr-sweep-decision (KOOL 23 ธ.ค.): ตารางสิทธิ์ DM ครบทุกช่อง — กัน "ใครทักใครได้" หลุดในอนาคต
 * อายุผู้ส่ง × อายุผู้รับ (ผู้ใหญ่ / วัยรุ่น / ไม่รู้อายุ) × ความสัมพันธ์ (ไม่รู้จัก / เพื่อน / เซิร์ฟเวอร์เดียวกัน) × ผู้รับเปิดรับคนแปลกหน้า
 * กติกา (CLAUDE.md): เพื่อน = ได้ · ไม่ใช่เพื่อน = ผู้ใหญ่ทั้งคู่ + (เซิร์ฟเวอร์เดียวกัน หรือผู้รับเปิดรับ) · ไม่รู้อายุ = ผู้เยาว์
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { canDm } from "../src/server/authz";
import { birthForAge, mkUser } from "./helpers";

type Age = "adult" | "teen" | "unknown";
type Rel = "none" | "friend" | "server";
const AGES: Age[] = ["adult", "teen", "unknown"];
const RELS: Rel[] = ["none", "friend", "server"];

async function user(age: Age) {
  const id = await mkUser({ birth: age === "teen" ? birthForAge(15) : birthForAge(30), zone: "vn" });
  if (age === "unknown") await env.DB.prepare("UPDATE profiles SET birth_date = NULL, age_group = 'unknown' WHERE id = ?").bind(id).run();
  return id;
}

async function relate(a: string, b: string, rel: Rel) {
  const now = Date.now();
  if (rel === "friend") {
    const [x, y] = a < b ? [a, b] : [b, a];
    await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)").bind(x, y, now).run();
  } else if (rel === "server") {
    const sid = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO servers (id, name, owner_id, country_zone, created_at) VALUES (?, 'Table', ?, 'th', ?)").bind(sid, a, now).run();
    for (const [u, role] of [[a, "owner"], [b, "member"]]) await env.DB.prepare("INSERT INTO members (server_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").bind(sid, u, role, now).run();
  }
}

const expected = (from: Age, to: Age, rel: Rel, open: boolean) => rel === "friend" || (from === "adult" && to === "adult" && (rel === "server" || open));

describe("ตาราง canDm: อายุ × อายุ × ความสัมพันธ์ × เปิดรับ", () => {
  for (const from of AGES)
    for (const to of AGES)
      for (const rel of RELS)
        for (const open of [false, true]) {
          const want = expected(from, to, rel, open);
          it(`${from} → ${to} · ${rel} · เปิดรับ=${open ? 1 : 0} ⇒ ${want ? "ได้" : "ไม่ได้"}`, async () => {
            const a = await user(from);
            const b = await user(to);
            await relate(a, b, rel);
            if (open) await env.DB.prepare("UPDATE profiles SET allow_stranger_dm = 1 WHERE id = ?").bind(b).run();
            expect(await canDm(env.DB, a, b, Date.now())).toBe(want);
          });
        }
});
