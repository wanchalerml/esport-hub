import { requireAppAdmin, requireRoom, requireUser } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run, uuid } from "../db";
import { forbidden, invalid, notFound } from "../errors";
import { getServer } from "./servers";
import { lfgSnapshot } from "./lfg";
import { postSnapshot } from "./posts";

export const REPORT_REASONS = ["spam", "harassment", "hate", "sexual", "minor_safety", "violence", "scam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface ReportInput {
  target_type: "message" | "user" | "server" | "lfg" | "post";
  target_id: string;
  /** จำเป็นเมื่อ target_type = 'message' */
  room?: string;
  reason: ReportReason;
  details?: string | null;
}

/** รายงาน: ต้องมองเห็นเป้าหมายได้จริง · ข้อความเก็บ snapshot (รวมข้อความที่ถูกซ่อนแล้ว) */
export async function submitReport(ctx: Ctx, input: ReportInput): Promise<string> {
  const uid = requireUser(ctx);
  if (!REPORT_REASONS.includes(input.reason)) throw invalid("invalid_reason");
  if (input.details && input.details.length > 1000) throw invalid("invalid_details");
  let snapshot: string | null = null;
  let room: string | null = null;
  if (input.target_type === "message") {
    if (!input.room) throw invalid("room_required");
    const access = await requireRoom(ctx, input.room).catch(() => null);
    if (!access) throw forbidden("target_not_visible");
    const stub = ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(input.room));
    const msg = await stub.getMessage(input.target_id, true);
    if (!msg) throw forbidden("target_not_visible");
    snapshot = JSON.stringify({ ...msg, room: input.room });
    room = input.room;
  } else if (input.target_type === "lfg") {
    // โพสต์หาทีม → บันทึกเป็นรายงานผู้ใช้ (เจ้าของโพสต์) พร้อม snapshot โพสต์
    const post = await lfgSnapshot(ctx, input.target_id);
    snapshot = JSON.stringify({ lfg: post });
    input = { ...input, target_type: "user", target_id: post.author_id };
  } else if (input.target_type === "post") {
    // โพสต์ไทม์ไลน์ (#timeline) → รายงานผู้ใช้ (ผู้เขียน) พร้อมสำเนาข้อความ
    const post = await postSnapshot(ctx, input.target_id);
    snapshot = JSON.stringify({ post });
    input = { ...input, target_type: "user", target_id: post.author_id };
  } else if (input.target_type === "user") {
    // snapshot โปรไฟล์ ณ ตอนรายงาน (#esport-profile) — ทีมรีวิวเห็นชื่อ/แนะนำตัว/สถานะ/รูปที่ถูกรายงาน แม้เจ้าตัวแก้ทีหลัง
    const prof = await first<Record<string, unknown>>(
      ctx.db,
      `SELECT p.username, p.display_name, p.bio, p.status_emoji, p.status_text, p.avatar_mode, a.token AS avatar_token
       FROM profiles p LEFT JOIN avatars a ON a.user_id = p.id WHERE p.id = ?`,
      input.target_id,
    );
    if (!prof) throw notFound();
    if (!snapshot) snapshot = JSON.stringify({ profile: prof });
  } else if (input.target_type === "server") {
    await getServer(ctx, input.target_id);
  } else {
    throw invalid("invalid_target_type");
  }
  const id = uuid();
  await run(
    ctx.db,
    `INSERT INTO reports (id, reporter_id, target_type, target_id, room, reason, details, snapshot, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    uid,
    input.target_type,
    input.target_id,
    room,
    input.reason,
    input.details ?? null,
    snapshot,
    ctx.now(),
  );
  return id;
}

export interface ReportRow {
  id: string;
  reporter_id: string | null;
  target_type: string;
  target_id: string;
  room: string | null;
  reason: string;
  details: string | null;
  snapshot: string | null;
  status: string;
  reviewed_by: string | null;
  reviewed_at: number | null;
  review_note: string | null;
  created_at: number;
}

/** รายงานของตัวเอง */
export async function listMyReports(ctx: Ctx) {
  const uid = requireUser(ctx);
  return all<Pick<ReportRow, "id" | "target_type" | "reason" | "status" | "created_at">>(
    ctx.db,
    "SELECT id, target_type, reason, status, created_at FROM reports WHERE reporter_id = ? ORDER BY created_at DESC",
    uid,
  );
}

/** คิวรีวิว (app_admins เท่านั้น) */
export async function reviewQueue(ctx: Ctx, status: "open" | "reviewing" | "actioned" | "dismissed" = "open") {
  await requireAppAdmin(ctx);
  return all<ReportRow>(ctx.db, "SELECT * FROM reports WHERE status = ? ORDER BY created_at LIMIT 200", status);
}

export async function reviewReport(ctx: Ctx, id: string, status: "reviewing" | "actioned" | "dismissed", note?: string | null) {
  const uid = await requireAppAdmin(ctx);
  if (!["reviewing", "actioned", "dismissed"].includes(status)) throw invalid("invalid_status");
  const r = await run(
    ctx.db,
    "UPDATE reports SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
    status,
    note ?? null,
    uid,
    ctx.now(),
    id,
  );
  if (!r.meta.changes) throw notFound();
}

/** แอดมินระบบลบ (ซ่อน) ข้อความจากคิวรีวิวได้ */
export async function adminHideMessage(ctx: Ctx, room: string, messageId: string) {
  const uid = await requireAppAdmin(ctx);
  const stub = ctx.env.CHAT_ROOM.get(ctx.env.CHAT_ROOM.idFromName(room));
  return stub.hideMessage(messageId, uid, true);
}
