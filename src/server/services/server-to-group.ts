import { blockedMap, isActive, isDmMember, requireActive, requireServerMember, requireServerOwner } from "../authz";
import type { Ctx } from "../ctx";
import { all, first } from "../db";
import { AppError, forbidden, invalid, notFound } from "../errors";
import { createGroupDm, GROUP_DM_MAX } from "./dm";

/**
 * #server-to-group (issue #248): ห้องเซิร์ฟเวอร์เดิม → กลุ่มแชท
 * ไม่มีตารางใหม่: id ของกลุ่มคำนวณจาก id เซิร์ฟเวอร์ → PRIMARY KEY กันสร้างซ้ำ และหากลุ่มใหม่เจอจากห้องเดิมโดยไม่ต้องจดที่ไหน
 * ห้องเดิม ข้อความ และสมาชิกไม่ถูกแตะ
 */
export async function groupIdOf(serverId: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`server-to-group:${serverId}`)));
  const x = [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** คนในเซิร์ฟเวอร์ตอนนี้ ไม่รวมคนที่ถูกแบน (อ่านเกินเพดานไป 1 ก็พอรู้ว่าเกิน) */
async function peopleOf(ctx: Ctx, serverId: string): Promise<string[]> {
  const rows = await all<{ user_id: string }>(
    ctx.db,
    `SELECT m.user_id FROM members m WHERE m.server_id = ?1
       AND NOT EXISTS (SELECT 1 FROM server_bans b WHERE b.server_id = ?1 AND b.user_id = m.user_id)
     ORDER BY m.joined_at LIMIT ?2`,
    serverId, GROUP_DM_MAX + 1,
  );
  return rows.map((r) => r.user_id);
}

const groupExists = async (ctx: Ctx, id: string) => !!(await first(ctx.db, "SELECT 1 AS x FROM dm_threads WHERE id = ?", id));

/** open = มีกลุ่มแล้วและฉันอยู่ในนั้น · group = เจ้าของเปลี่ยนได้ · dm = เหลือ 2 คน */
export type ToGroupOffer = { kind: "open"; room: string } | { kind: "group"; name: string } | { kind: "dm"; peer: string };

/** แถบในห้องเดิม · null = ไม่มีแถบ */
export async function toGroupOffer(ctx: Ctx, serverId: string): Promise<ToGroupOffer | null> {
  const role = await requireServerMember(ctx, serverId);
  const id = await groupIdOf(serverId);
  if (await isDmMember(ctx.db, id, ctx.userId)) return { kind: "open", room: `dm:${id}` };
  // เคยเปลี่ยนแล้วแต่ออกจากกลุ่มใหม่ไปเอง → ไม่ชวนซ้ำ
  if (role !== "owner" || (await groupExists(ctx, id))) return null;
  const people = await peopleOf(ctx, serverId);
  if (people.length === 2) return { kind: "dm", peer: people.find((x) => x !== ctx.userId)! };
  if (people.length < 3 || people.length > GROUP_DM_MAX) return null;
  const s = await first<{ name: string }>(ctx.db, "SELECT name FROM servers WHERE id = ?", serverId);
  return s && { kind: "group", name: s.name };
}

/** เพิ่มใครไม่ได้สักคน = ไม่สร้าง และตอบเหมือนกันทุกเหตุผล (ไม่บอกชื่อ อายุ หรือว่าใครบล็อกใคร) */
const cannotAdd = () => forbidden("to_group_blocked");

export async function serverToGroup(ctx: Ctx, serverId: string): Promise<string> {
  const uid = await requireActive(ctx);
  await requireServerOwner(ctx, serverId);
  const id = await groupIdOf(serverId);
  const already = async () => {
    if (await isDmMember(ctx.db, id, uid)) return id;
    if (await groupExists(ctx, id)) throw notFound();
    return null;
  };
  const done = await already();
  if (done) return done;

  const people = await peopleOf(ctx, serverId);
  if (people.length < 3 || people.length > GROUP_DM_MAX) throw invalid("group_size_invalid");
  const others = people.filter((x) => x !== uid);
  // createGroupDm ตรวจจากฝั่งผู้สร้าง · ปุ่มนี้รวมคนทีเดียวโดยไม่ได้เลือกเอง จึงตรวจเพิ่ม: ทุกบัญชีใช้งานได้ และไม่มีคู่ไหนบล็อกกัน
  for (const o of others) if (!(await isActive(ctx.db, o))) throw cannotAdd();
  const blocks = await blockedMap(ctx.db, people);
  if (people.some((a) => people.some((b) => blocks.get(a)?.has(b)))) throw cannotAdd();

  const s = await first<{ name: string }>(ctx.db, "SELECT name FROM servers WHERE id = ?", serverId);
  try {
    return await createGroupDm(ctx, others, s?.name, id);
  } catch (e) {
    if (e instanceof AppError && (e.code === "dm_not_allowed" || e.code === "group_minor_protected")) throw cannotAdd();
    // กดพร้อมกัน: อีกคำขอสร้างไปก่อน (id ซ้ำ) → ใช้กลุ่มนั้น
    const again = await already();
    if (again) return again;
    throw e;
  }
}
