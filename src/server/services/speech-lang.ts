/**
 * #stt-spoken-lang (issue #232): ภาษาที่ "พูด" ≠ ภาษาเมนู · ใช้จุดเดียวทั้งข้อความเสียงในห้องและผู้ช่วย AI
 * ลำดับ: (ก) ตั้งเอง (profiles.speech_lang) → (ข) ตัวอักษรของข้อความล่าสุดที่พิมพ์เอง → (ค) ภาษาเมนู → ค่าเริ่มของแอป
 * ไม่คืนค่าว่าง: ห้ามปล่อยให้โมเดลเดาภาษาเองกับคลิปสั้น (เคยเดาไทยเป็นเวียดนาม)
 */
import { defaultLocale, isLocale, type Locale } from "@/i18n/dict";
import { typedLang } from "@/lib/typed-lang";
import { requireActive } from "../authz";
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import { invalid } from "../errors";

export async function spokenLang(db: D1Database, uid: string, typed: string[] = [], menu?: string | null): Promise<Locale> {
  const p = await first<{ s: string | null; l: string | null }>(db, "SELECT speech_lang AS s, coalesce(ui_locale, locale) AS l FROM profiles WHERE id = ?", uid).catch(() => null);
  if (isLocale(p?.s)) return p.s;
  return typedLang(typed) ?? (isLocale(menu) ? menu : isLocale(p?.l) ? p.l : defaultLocale);
}

export async function mySpeechLang(ctx: Ctx): Promise<{ lang: Locale | null }> {
  const uid = await requireActive(ctx);
  const p = await first<{ s: string | null }>(ctx.db, "SELECT speech_lang AS s FROM profiles WHERE id = ?", uid);
  return { lang: isLocale(p?.s) ? p.s : null };
}

/** null = อัตโนมัติ */
export async function setSpeechLang(ctx: Ctx, lang: unknown): Promise<{ lang: Locale | null }> {
  const uid = await requireActive(ctx);
  if (lang !== null && !isLocale(lang)) throw invalid("invalid_locale");
  await run(ctx.db, "UPDATE profiles SET speech_lang = ?, updated_at = ? WHERE id = ?", lang, ctx.now(), uid);
  return { lang };
}
