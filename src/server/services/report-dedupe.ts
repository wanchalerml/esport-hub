/**
 * #report-dedupe (superapp-82 · Kelvin 11 ธ.ค. 2569): รวมเรื่องแจ้งปัญหาที่คล้ายกันเป็นกลุ่ม
 * - เรื่องใหม่ → หาเรื่องเปิดอยู่ (ไม่ใช่แก้แล้ว) ใน 30 วัน หน้าเดียวกัน (ตัดรหัส/ตัวเลขในเส้นทางออก)
 *   และ (error code ตรงกัน + คำสำคัญซ้ำ ≥ 15% หรือ คำสำคัญซ้ำ ≥ 40% แบบ Jaccard) → เข้ากลุ่มของเรื่องนั้น
 *   (error ล่าสุดเป็นของทั้งแอปต่อผู้ใช้ ไม่ใช่ของเรื่องนั้นเสมอ → ใช้ error อย่างเดียวไม่พอ)
 * - ไม่ใช้ AI (ฟรี · อธิบายได้) · แอดมินรวม/แยกเองได้ (group_manual = ระบบไม่จับเข้ากลุ่มอีก)
 * - หัวกลุ่ม (group_id NULL) = แถวเดียวในรายการแอดมิน · "N คนแจ้ง" = ผู้แจ้งไม่ซ้ำในกลุ่ม · เรียงตามจำนวนคน
 * - สถานะ/ตอบ/ปิดจาก deploy ที่หัวกลุ่ม = ทั้งกลุ่ม (ทุกคนในกลุ่มได้ข้อความ)
 */
import { requireAppAdmin } from "../authz";
import type { Ctx } from "../ctx";
import { all, first, run } from "../db";
import { AppError, invalid, notFound } from "../errors";

export const GROUP_WINDOW_MS = 30 * 24 * 3600_000;
export const GROUP_CANDIDATES = 200;
/** คำสำคัญซ้ำอย่างเดียว */
export const KEYWORD_MIN = 0.4;
/** คำสำคัญซ้ำขั้นต่ำเมื่อ error code ตรงกัน */
export const KEYWORD_WITH_ERROR = 0.15;
/** กลุ่มที่มีคนแจ้ง ≥ นี้ = ส่งคิว DEV */
export const DEV_QUEUE_PEOPLE = 2;

/** /chat/rooms/abc123?x → /rooms/:id */
export function pageKey(p: string | null): string {
  if (!p) return "";
  const path = p.split(/[?#]/)[0].replace(/^\/chat(?=\/|$)/, "") || "/";
  return path
    .split("/")
    .map((s) => (/\d/.test(s) || s.length >= 16 ? ":id" : s.toLowerCase()))
    .join("/");
}

export function errorCodes(j: string | null): Set<string> {
  try {
    const a = JSON.parse(j ?? "[]") as { area?: unknown; code?: unknown }[];
    return new Set(Array.isArray(a) ? a.filter((e) => typeof e?.code === "string").map((e) => `${String(e.area ?? "")}:${String(e.code)}`) : []);
  } catch {
    return new Set();
  }
}

const STOP = new Set(["the", "and", "not", "can", "cant", "can't", "app", "is", "it", "to", "a", "ไม่", "ได้", "ที่", "และ", "แล้ว", "มัน", "ครับ", "ค่ะ", "คะ", "นะ", "จ้า", "อะ", "เลย", "มี", "เป็น", "ก็", "จะ", "ให้", "กับ", "ของ", "ใน", "แต่"]);
const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("th", { granularity: "word" }) : null;

export function keywords(msg: string): Set<string> {
  const text = msg.toLowerCase().slice(0, 2000);
  const words = seg ? [...seg.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment) : text.split(/[^\p{L}\p{N}]+/u);
  return new Set(words.map((w) => w.trim()).filter((w) => w.length >= 2 && !STOP.has(w)));
}

function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}

export interface ReportSig {
  page: string | null;
  message: string;
  recent_errors: string | null;
}
/** 0 = ไม่เข้ากลุ่ม · หน้าต้องตรง · error ตรง + คำ ≥ 15% = 2+ · คำ ≥ 40% = 0.4–1 */
export function similarity(a: ReportSig, b: ReportSig): number {
  if (pageKey(a.page) !== pageKey(b.page)) return 0;
  const ea = errorCodes(a.recent_errors);
  const eb = errorCodes(b.recent_errors);
  const j = jaccard(keywords(a.message), keywords(b.message));
  if (j >= KEYWORD_WITH_ERROR && [...ea].some((c) => eb.has(c))) return 2 + j;
  return j >= KEYWORD_MIN ? j : 0;
}

/** เรื่องใหม่ → เข้ากลุ่มที่คล้ายที่สุด (หรือกลุ่มของเรื่องเดิมที่เพิ่งเปิดกลับจาก #report-reply) · คืนรหัสหัวกลุ่ม */
export async function assignGroup(ctx: Ctx, newId: string, reopened: string | null = null): Promise<string | null> {
  const cur = await first<ReportSig & { group_id: string | null }>(ctx.db, "SELECT page, message, recent_errors, group_id FROM feedback WHERE id = ? AND kind = 'bug'", newId);
  if (!cur || cur.group_id) return cur?.group_id ?? null;
  let head: string | null = null;
  if (reopened) head = (await first<{ h: string }>(ctx.db, "SELECT coalesce(group_id, id) AS h FROM feedback WHERE id = ?", reopened))?.h ?? null;
  if (!head) {
    const cands = await all<ReportSig & { head: string }>(
      ctx.db,
      `SELECT f.page, f.message, f.recent_errors, coalesce(f.group_id, f.id) AS head
         FROM feedback f LEFT JOIN feedback h ON h.id = f.group_id
        WHERE f.kind = 'bug' AND f.id <> ? AND f.created_at > ? AND coalesce(h.state, f.state) <> 'fixed'
        ORDER BY f.created_at DESC LIMIT ?`,
      newId,
      ctx.now() - GROUP_WINDOW_MS,
      GROUP_CANDIDATES,
    );
    let best = 0;
    for (const c of cands) {
      const s = similarity(cur, c);
      if (s > best) [best, head] = [s, c.head];
    }
  }
  if (!head || head === newId) return null;
  await run(ctx.db, "UPDATE feedback SET group_id = ? WHERE id = ?", head, newId);
  return head;
}

/** รหัสเต็มหรือ 8 ตัวแรก → เรื่องเดียว */
async function resolve(ctx: Ctx, ref: unknown) {
  const r = typeof ref === "string" ? ref.trim().replace(/^#/, "").toLowerCase() : "";
  if (!/^[0-9a-f][0-9a-f-]{7,35}$/.test(r)) throw invalid("bad_ref");
  const hits = await all<{ id: string; group_id: string | null }>(ctx.db, "SELECT id, group_id FROM feedback WHERE kind = 'bug' AND id LIKE ? LIMIT 2", `${r}%`);
  if (hits.length !== 1) throw notFound();
  return hits[0];
}

/** หัวกลุ่ม + สมาชิก (ใช้กับสถานะ/ตอบ/ปิดทั้งกลุ่ม) */
export async function groupIdsOf(ctx: Ctx, id: string): Promise<string[]> {
  const h = await first<{ h: string }>(ctx.db, "SELECT coalesce(group_id, id) AS h FROM feedback WHERE id = ?", id);
  if (!h) return [];
  return (await all<{ id: string }>(ctx.db, "SELECT id FROM feedback WHERE id = ? OR group_id = ? ORDER BY created_at", h.h, h.h)).map((r) => r.id);
}

/** แอดมิน: รวมกลุ่มของ id เข้ากับกลุ่มของ into */
export async function mergeReports(ctx: Ctx, id: string, into: unknown) {
  await requireAppAdmin(ctx);
  const a = await first<{ id: string; group_id: string | null }>(ctx.db, "SELECT id, group_id FROM feedback WHERE id = ? AND kind = 'bug'", id);
  if (!a) throw notFound();
  const b = await resolve(ctx, into);
  const ha = a.group_id ?? a.id;
  const hb = b.group_id ?? b.id;
  if (ha === hb) throw new AppError("same_group", 409);
  await ctx.db.batch([
    ctx.db.prepare("UPDATE feedback SET group_id = ?, group_manual = 1 WHERE id = ? OR group_id = ?").bind(hb, ha, ha),
    ctx.db.prepare("UPDATE feedback SET group_manual = 1 WHERE id = ?").bind(hb),
  ]);
  return { ok: true, head: hb };
}

/** แอดมิน: แยกเรื่องนี้ออกจากกลุ่ม (เป็นหัวกลุ่ม = คนถัดไปเป็นหัวแทน) · ระบบไม่จับเข้ากลุ่มอีก */
export async function splitReport(ctx: Ctx, id: string) {
  await requireAppAdmin(ctx);
  const a = await first<{ id: string; group_id: string | null; state: string; state_at: number | null; status: string }>(ctx.db, "SELECT id, group_id, state, state_at, status FROM feedback WHERE id = ? AND kind = 'bug'", id);
  if (!a) throw notFound();
  if (a.group_id) {
    await run(ctx.db, "UPDATE feedback SET group_id = NULL, group_manual = 1 WHERE id = ?", id);
    return { ok: true, head: a.group_id };
  }
  const next = await first<{ id: string }>(ctx.db, "SELECT id FROM feedback WHERE group_id = ? ORDER BY created_at LIMIT 1", id);
  if (!next) throw new AppError("not_grouped", 409);
  await ctx.db.batch([
    // หัวใหม่รับสถานะกลุ่มต่อ
    ctx.db.prepare("UPDATE feedback SET group_id = NULL, state = ?, state_at = ?, status = ? WHERE id = ?").bind(a.state, a.state_at, a.status, next.id),
    ctx.db.prepare("UPDATE feedback SET group_id = ? WHERE group_id = ?").bind(next.id, id),
    ctx.db.prepare("UPDATE feedback SET group_manual = 1 WHERE id = ?").bind(id),
  ]);
  return { ok: true, head: next.id };
}

export interface GroupInfo {
  people: number;
  size: number;
  devQueue: boolean;
  members: { id: string; message: string; created_at: number; name: string | null }[];
}
/** แอดมิน: ข้อมูลกลุ่มของหัวกลุ่มหลายเรื่อง (สมาชิก ≤ 20/กลุ่ม · ชื่อที่แสดงเท่านั้น) */
export async function groupsOf(ctx: Ctx, heads: string[]): Promise<Map<string, GroupInfo>> {
  await requireAppAdmin(ctx);
  const out = new Map<string, GroupInfo>();
  if (!heads.length) return out;
  const q = heads.map(() => "?").join(",");
  const stats = await all<{ h: string; people: number; size: number }>(
    ctx.db,
    `SELECT coalesce(group_id, id) AS h, count(DISTINCT coalesce(user_id, id)) AS people, count(*) AS size FROM feedback WHERE id IN (${q}) OR group_id IN (${q}) GROUP BY h`,
    ...heads,
    ...heads,
  );
  for (const s of stats) out.set(s.h, { people: s.people, size: s.size, devQueue: s.people >= DEV_QUEUE_PEOPLE, members: [] });
  const mem = await all<{ id: string; group_id: string; message: string; created_at: number; name: string | null }>(
    ctx.db,
    `SELECT f.id, f.group_id, f.message, f.created_at, p.display_name AS name FROM feedback f LEFT JOIN profiles p ON p.id = f.user_id WHERE f.group_id IN (${q}) ORDER BY f.created_at DESC`,
    ...heads,
  );
  for (const m of mem) {
    const g = out.get(m.group_id);
    if (g && g.members.length < 20) g.members.push({ id: m.id, message: m.message, created_at: m.created_at, name: m.name });
  }
  return out;
}
