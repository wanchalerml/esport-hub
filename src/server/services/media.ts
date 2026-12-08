/**
 * รูปแนบแบบ URL สุ่ม (#esport-safety ข้อ 3) — ให้รูปผ่าน cache ของโซน เพื่อให้ Cloudflare CSAM Scanning Tool สแกนได้
 * token = UUID v4 ของไฟล์ (122 บิตสุ่ม เดาไม่ได้) · /m/<token>.<ext> ไม่ต้องล็อกอิน (รู้ URL = ดูได้)
 * ข้อเสีย/ทางเลือก: docs/gate-b-checklist.md หัวข้อ CSAM
 */
import type { Ctx } from "../ctx";
import { first, run } from "../db";
import { withBase } from "@/lib/base-path";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function registerMediaToken(ctx: Ctx, token: string, key: string, room: string, authorId: string) {
  if (!TOKEN_RE.test(token)) return;
  await run(ctx.db, "INSERT INTO media_tokens (token, r2_key, room, author_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", token, key, room, authorId, ctx.now());
}

export async function mediaKeyForToken(ctx: Ctx, token: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  return (await first<{ r2_key: string }>(ctx.db, "SELECT r2_key FROM media_tokens WHERE token = ?", token))?.r2_key ?? null;
}

/** URL ที่ client ใช้แสดงรูป */
export function mediaUrl(key: string, capability: boolean): string {
  if (!capability) return withBase(`/api/media/${key}`);
  const file = key.split("/").pop()!;
  return withBase(`/m/${file}`);
}
