import type { Env } from "../env";
import { EMAIL_RE } from "./email";

/** อีเมลผู้ตรวจตายตัว (#2 ไว้โทรหากันจากเครื่องที่ 2) · ไม่ต้องมีกล่องเมลจริง */
export const REVIEWER_DEFAULT_EMAILS = ["play-review@aaiixz.com", "play-review-2@aaiixz.com"] as const;
/** #reviewer-contract-v2: เซสชันผู้ตรวจอายุ 1 วัน ไม่เลื่อนต่อ (readSession เลื่อนเมื่อ last_seen > 24 ชม. แต่ตอนนั้นหมดอายุแล้ว) */
export const REVIEWER_SESSION_TTL_MS = 24 * 3600_000;
/** cookie ธงแถบ "บัญชีผู้ตรวจ" (ใช้แสดงผลอย่างเดียว ไม่ใช่สิทธิ์ · อายุเท่าเซสชันผู้ตรวจ) */
export const REVIEWER_FLAG_COOKIE = "__Host-eh_rev";

export function reviewerEmails(env: Pick<Env, "REVIEWER_EMAILS">): string[] {
  const set = String(env.REVIEWER_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => EMAIL_RE.test(s));
  return set.length ? set : [...REVIEWER_DEFAULT_EMAILS];
}

export const reviewerFlagCookie = () => `${REVIEWER_FLAG_COOKIE}=1; Path=/; Max-Age=${REVIEWER_SESSION_TTL_MS / 1000}; Secure; SameSite=Lax`;
export const clearReviewerFlagCookie = () => `${REVIEWER_FLAG_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax`;
