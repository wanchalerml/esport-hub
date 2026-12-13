/**
 * #admin-user-list-plus ③: บัญชีใหม่มาจากไหน (บันทึกครั้งเดียวตอนสร้างบัญชี)
 * - next เป็นลิงก์เชิญเซิร์ฟเวอร์ /invite/<code> หรือลิงก์เพื่อน /f/<token> ที่ยังใช้ได้ = "invite" + คนเชิญ
 * - ไม่งั้นตามช่องทางเข้า: sso (Super Apps) / google / email / other
 * - ?ref= หรือ utm_source= ใน next = signup_ref (ตัวอักษรปลอดภัย ≤ 64)
 */
import { stripBase } from "@/lib/base-path";
import { sha256 } from "./crypto";
import type { Ctx } from "../ctx";
import { first, run } from "../db";

export type SignupVia = "google" | "sso" | "email" | "other";
export const SIGNUP_SOURCES = ["invite", "sso", "google", "email", "other"] as const;
export type SignupSource = (typeof SIGNUP_SOURCES)[number];

const REF_RE = /^[A-Za-z0-9_.-]{1,64}$/;

export async function signupSourceOf(db: D1Database, via: SignupVia, next: string | null | undefined) {
  let source: SignupSource = via;
  let inviter: string | null = null;
  let ref: string | null = null;
  if (next && next.startsWith("/")) {
    const u = new URL(next, "https://x.invalid");
    const path = stripBase(u.pathname);
    const inv = path.match(/^\/invite\/([^/]+)$/);
    const fr = path.match(/^\/f\/([^/]+)$/);
    const who = inv
      ? await first<{ id: string }>(db, "SELECT created_by AS id FROM invites WHERE code = ?", decodeURIComponent(inv[1]))
      : fr
        ? await first<{ id: string }>(db, "SELECT user_id AS id FROM friend_links WHERE token = ?", decodeURIComponent(fr[1]))
        : null;
    if (who) {
      source = "invite";
      inviter = who.id;
    }
    const r = u.searchParams.get("ref") ?? u.searchParams.get("utm_source");
    if (r && REF_RE.test(r)) ref = r;
  }
  return { source, inviter, ref };
}

export async function recordSignupSource(ctx: Ctx, userId: string, via: SignupVia, next: string | null | undefined) {
  const s = await signupSourceOf(ctx.db, via, next);
  const ip8 = ctx.ip ? (await sha256(`signup:${ctx.ip}`)).slice(0, 8) : null;
  await run(ctx.db, "UPDATE users SET signup_source = ?, signup_inviter = ?, signup_ref = ?, signup_ip8 = ? WHERE id = ?", s.source, s.inviter, s.ref, ip8, userId);
}
