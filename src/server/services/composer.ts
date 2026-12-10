/**
 * #chat-composer-plus: ปุ่ม + รวมทุกอย่าง · ข้าง + โชว์ 2 ปุ่มที่ผู้ใช้คนนั้นใช้บ่อยสุด (ต่อบัญชี ตามทุกเครื่อง)
 * ยังไม่มีข้อมูล = กล้อง + สติกเกอร์ · ลำดับคำนวณตอนเปิดห้อง (หน้าไม่สลับปุ่มระหว่างใช้)
 */
import type { Ctx } from "../ctx";
import { all, run } from "../db";
import { invalid } from "../errors";
import { requireActive } from "../authz";

export const COMPOSER_ACTIONS = ["camera", "file", "sticker", "location"] as const;
export type ComposerAction = (typeof COMPOSER_ACTIONS)[number];
export const DEFAULT_QUICK: ComposerAction[] = ["camera", "sticker"];

export async function recordComposerUse(ctx: Ctx, action: string): Promise<void> {
  const uid = await requireActive(ctx);
  if (!COMPOSER_ACTIONS.includes(action as ComposerAction)) throw invalid("invalid_action");
  await run(
    ctx.db,
    "INSERT INTO composer_usage (user_id, action, n, last_at) VALUES (?, ?, 1, ?) ON CONFLICT (user_id, action) DO UPDATE SET n = n + 1, last_at = excluded.last_at",
    uid,
    action,
    ctx.now(),
  );
}

/** 2 ปุ่มใช้บ่อยสุด (นับมาก → ใช้ล่าสุด) · ไม่ครบ 2 = เติมจากค่าเริ่มต้น กล้อง → สติกเกอร์ → ไฟล์ */
export async function quickActions(ctx: Ctx): Promise<ComposerAction[]> {
  if (!ctx.userId) return [...DEFAULT_QUICK];
  const rows = await all<{ action: ComposerAction }>(ctx.db, "SELECT action FROM composer_usage WHERE user_id = ? AND n > 0 ORDER BY n DESC, last_at DESC LIMIT 2", ctx.userId);
  const out = rows.map((r) => r.action).filter((a) => COMPOSER_ACTIONS.includes(a));
  for (const d of [...DEFAULT_QUICK, "file" as const]) if (out.length < 2 && !out.includes(d)) out.push(d);
  return out;
}
