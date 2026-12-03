/**
 * คลังการใช้งานแอปของผู้ช่วย AI (#esport-ai-media ข้อ 4) — สร้างจากคู่มือ /help (5 ภาษา) อัตโนมัติ
 * ข้อความอยู่ใน bundle → deploy ใหม่ = ผู้ช่วยรู้คู่มือฉบับล่าสุดทันที (ไม่ต้องกรอกคลังเอง)
 * ส่งต่อท้าย system prompt (cache ร่วมทุกคนในภาษาเดียวกัน)
 */
import { isLocale, type Locale } from "@/i18n/dict";
import { loadLocale } from "@/i18n/load";
import { guidePlain } from "@/guide/icons";
import { loadGuide } from "@/guide/text";
import { GUIDE_TOPICS } from "@/guide/topics";

const cache = new Map<Locale, string>();

export async function appGuide(lang: string): Promise<string> {
  const l: Locale = isLocale(lang) ? lang : "th";
  const hit = cache.get(l);
  if (hit) return hit;
  const [g, { u }] = await Promise.all([loadGuide(l), loadLocale(l)]);
  const parts = GUIDE_TOPICS.map((t) => {
    const x = g.topics[t.id];
    return `## ${x.title} (/help#${t.id})\n${x.steps.map((s, i) => `${i + 1}. ${guidePlain(s, u)}`).join("\n")}`;
  });
  const text = `<app_guide>\n${g.title} — /help\n\n${parts.join("\n\n")}\n</app_guide>`;
  cache.set(l, text);
  return text;
}
