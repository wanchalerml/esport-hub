/**
 * แปลข้อความแชท (#esport-translate) — ฟรีเท่านั้น
 * ลำดับ: (ก) Translator API ในเบราว์เซอร์ (on-device · ทำฝั่ง client) → (ข) Workers AI @cf/meta/m2m100-1.2b ผ่าน Worker เรา
 * ไม่แปล @mention · ลิงก์ · อีโมจิ · ชื่อเกม (แทนด้วยตัวยึดก่อนส่ง แล้วคืนค่าเดิม)
 */
import type { Env } from "../env";
import { utcDay } from "../usage";

export const TRANSLATE_MODEL = "@cf/meta/m2m100-1.2b";
export const FREE_NEURONS_PER_DAY = 10_000;
/** 31,050 neurons ต่อ 1M token (เข้า+ออก) ของ m2m100 ตามราคา Workers AI */
export const NEURONS_PER_TOKEN = 31_050 / 1_000_000;
export const MAX_CHARS = 500;
export const USER_DAILY_LIMIT = 200;
export const AUTO_STOP_RATIO = 0.8;

import { detectLang, protect, restore, UI_TO_LANG, type Lang } from "@/lib/translate-text";
export { detectLang, protect, restore, UI_TO_LANG, type Lang };

export const estimateNeurons = (input: string, output: string) => Math.ceil(((input.length + output.length) / 3) * NEURONS_PER_TOKEN * 100) / 100;

/** เรียก Workers AI (หรือตัวจำลองเมื่อ AI_MOCK=1 · ใช้ใน E2E/preview ที่ยังไม่ผูก AI) */
export async function runModel(env: Env, text: string, source: Lang, target: Lang): Promise<string> {
  if (env.AI_MOCK === "1" || !env.AI) {
    if (env.AI_MOCK !== "1") throw new Error("ai_not_configured");
    return `[${target}] ${text}`;
  }
  const r = (await env.AI.run(TRANSLATE_MODEL, { text, source_lang: source === "unknown" ? "en" : source, target_lang: target })) as { translated_text?: string };
  if (!r?.translated_text) throw new Error("ai_failed");
  return r.translated_text;
}

/** โควตาทั้งระบบวันนี้ */
export async function aiUsageToday(db: D1Database, now = Date.now()) {
  const r = await db.prepare("SELECT neurons, requests FROM ai_usage_daily WHERE day = ?").bind(utcDay(now)).first<{ neurons: number; requests: number }>();
  return { day: utcDay(now), neurons: r?.neurons ?? 0, requests: r?.requests ?? 0, limit: FREE_NEURONS_PER_DAY };
}
