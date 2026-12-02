/** #esport-translate: ตรวจภาษา · กันส่วนที่ห้ามแปล · DO แปล+cache · สิทธิ์ · ซ่อนข้อความ = ลบคำแปล · โควตา 80%/100% · เพดานต่อผู้ใช้ · ตัวกรองคำหยาบ */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { detectLang, protect, restore } from "../src/lib/translate-text";
import { AUTO_STOP_RATIO, FREE_NEURONS_PER_DAY, USER_DAILY_LIMIT, estimateNeurons } from "../src/server/translate/core";
import { resetSafetyCache } from "../src/server/safety/filter";
import { startDm } from "../src/server/services/dm";
import { utcDay } from "../src/server/usage";
import { ctxOf, mkUser } from "./helpers";

async function befriend(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, 0)").bind(x, y).run();
}
async function dmWith() {
  const a = await mkUser();
  const b = await mkUser();
  await befriend(a, b);
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  return { a, b, room, stub: env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)) };
}
/** RPC ไปยัง DO: จับข้อผิดพลาดเป็นข้อความ (rejects ตรง ๆ ทำให้ vitest-pool-workers รายงาน unhandled) */
async function rpcErr(fn: () => Promise<unknown>) {
  try {
    await fn();
    return "no_error";
  } catch (e) {
    return (e as Error).message;
  }
}
const setUsage = (neurons: number) =>
  env.DB.prepare("INSERT INTO ai_usage_daily (day, neurons, requests) VALUES (?, ?, 0) ON CONFLICT (day) DO UPDATE SET neurons = excluded.neurons").bind(utcDay(), neurons).run();

describe("ตรวจภาษา + กันส่วนที่ห้ามแปล", () => {
  it("ตรวจภาษาจากตัวอักษร (ไม่เสียโควตา)", () => {
    expect(detectLang("สวัสดีครับ ไปเล่นกัน")).toBe("th");
    expect(detectLang("ສະບາຍດີ ໄປຫຼິ້ນກັນ")).toBe("lo");
    expect(detectLang("같이 게임하자")).toBe("ko");
    expect(detectLang("我们一起玩吧")).toBe("zh");
    expect(detectLang("一緒にゲームしよう")).toBe("ja");
    expect(detectLang("let's play ranked")).toBe("en");
    expect(detectLang("chơi game không")).toBe("vi");
    expect(detectLang("🎮 https://x.com @nok_1")).toBe("unknown");
  });

  it("ไม่แปล @mention ลิงก์ อีโมจิ ชื่อเกม · ตัวยึดหายก็ยังคืนของเดิม", () => {
    const p = protect("@nok_1 เล่น Valorant ไหม 🎮 https://arena.aaiixz.com/s/1", ["Valorant"]);
    expect(p.text).not.toMatch(/@nok_1|Valorant|🎮|https:/);
    expect(restore(p.text, p.slots)).toBe("@nok_1 เล่น Valorant ไหม 🎮 https://arena.aaiixz.com/s/1");
    expect(restore("translated [[0]] text", ["@nok_1", "🎮"])).toBe("translated @nok_1 text 🎮");
  });

  it("ประมาณการ neurons: ข้อความสั้น ~ 1–3 neurons (≈ หลายพันข้อความ/วัน ในโควตาฟรี)", () => {
    const n = estimateNeurons("x".repeat(60), "y".repeat(60));
    expect(n).toBeGreaterThan(0.5);
    expect(n).toBeLessThan(3);
    expect(FREE_NEURONS_PER_DAY / n).toBeGreaterThan(3000);
  });
});

describe("DO แปลข้อความ (AI จำลอง)", () => {
  it("แปลเป็นภาษา UI ผู้อ่าน · cache ในห้อง (แปลครั้งเดียว) · ภาษาเดียวกัน = ไม่แปล", async () => {
    const { a, b, room, stub } = await dmWith();
    await setUsage(0);
    const m = await stub.sendMessage(room, a, { content: "같이 게임하자 @nok_1" });
    const r1 = await stub.translateMessage(room, b, m.id, "th", false);
    expect(r1).toMatchObject({ source: "ko", cached: false });
    expect(r1.text).toContain("[th]");
    expect(r1.text).toContain("@nok_1");
    const r2 = await stub.translateMessage(room, a, m.id, "th", false);
    expect(r2.cached).toBe(true);
    const u = await env.DB.prepare("SELECT requests FROM ai_usage_daily WHERE day = ?").bind(utcDay()).first<{ requests: number }>();
    expect(u!.requests).toBe(1);
    expect((await stub.translateMessage(room, b, m.id, "ko", false)).text).toBe("같이 게임하자 @nok_1");
  });

  it("คนนอกห้องแปลไม่ได้ · ข้อความถูกซ่อน = ลบคำแปล + แปลไม่ได้", async () => {
    const { a, b, room, stub } = await dmWith();
    await setUsage(0);
    const m = await stub.sendMessage(room, a, { content: "hello friends" });
    await stub.translateMessage(room, b, m.id, "th", false);
    const outsider = await mkUser();
    expect(await rpcErr(() => stub.translateMessage(room, outsider, m.id, "th", false))).not.toBe("no_error");
    await stub.hideMessage(m.id, a, false);
    expect(await rpcErr(() => stub.translateMessage(room, b, m.id, "th", false))).toContain("message_unavailable");
  });

  it("โควตา: ≥80% หยุดแปลอัตโนมัติ (กดเองได้) · ≥100% แจ้งโควตาหมด", async () => {
    const { a, b, room, stub } = await dmWith();
    const m1 = await stub.sendMessage(room, a, { content: "good game everyone" });
    const m2 = await stub.sendMessage(room, a, { content: "see you tomorrow" });
    await setUsage(FREE_NEURONS_PER_DAY * AUTO_STOP_RATIO);
    expect(await rpcErr(() => stub.translateMessage(room, b, m1.id, "th", true))).toContain("auto_paused");
    expect((await stub.translateMessage(room, b, m1.id, "th", false)).cached).toBe(false);
    await setUsage(FREE_NEURONS_PER_DAY);
    expect(await rpcErr(() => stub.translateMessage(room, b, m2.id, "th", false))).toContain("translate_quota");
    await setUsage(0);
  });

  it("เพดานต่อผู้ใช้/วัน", async () => {
    const { a, b, room, stub } = await dmWith();
    await setUsage(0);
    const m = await stub.sendMessage(room, a, { content: "nice play" });
    await env.DB.prepare("INSERT INTO translate_user_daily (day, user_id, n) VALUES (?, ?, ?)").bind(utcDay(), b, USER_DAILY_LIMIT).run();
    expect(await rpcErr(() => stub.translateMessage(room, b, m.id, "th", false))).toContain("translate_user_limit");
  });

  it("ตัวกรองคำหยาบทำงานกับคำแปลด้วย", async () => {
    const { a, b, room, stub } = await dmWith();
    await setUsage(0);
    const m = await stub.sendMessage(room, a, { content: "zzbadword is here" });
    await env.DB.prepare("INSERT INTO safety_words (word, lang, added_by, created_at) VALUES ('zzbadword', 'en', NULL, 0) ON CONFLICT DO NOTHING").run();
    resetSafetyCache();
    const r = await stub.translateMessage(room, b, m.id, "th", false);
    expect(r.text).not.toContain("zzbadword");
  });
});
