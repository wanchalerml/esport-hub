/**
 * ลิงก์ "คุยกับกิลด์บน Arena" จากเกม Lumivara (#esport-p3 ข้อ 8) — สเปกฝั่งเกม: docs/lumivara-link.md
 * payload ที่เซ็น: "v2\n<guild>\n<name>\n<role>\n<exp>\n<nonce>" ด้วย HMAC-SHA256(LUMIVARA_LINK_SECRET) เป็น hex
 * - nonce ใช้ได้ครั้งเดียว (ตอนกดเข้า/สร้าง) กันส่งต่อลิงก์ให้คนนอกกิลด์ (#esport-safety 0b)
 * - คนที่ถูกแบนจากเซิร์ฟเวอร์กิลด์เข้าผ่านลิงก์ไม่ได้
 * - exp = unix วินาที · ต้องยังไม่หมดอายุ และไม่ไกลกว่า 15 นาทีข้างหน้า
 * - มีเซิร์ฟเวอร์กิลด์แล้ว → พาเข้า · ยังไม่มี → หัวกิลด์ (role = leader) สร้างจากแม่แบบได้
 * ไม่แตะ repo/shop/ทางรับเงิน Gold ของ Lumivara
 */
import { requireActive, serverRole } from "../authz";
import { safeEqual } from "../auth/crypto";
import type { Ctx } from "../ctx";
import type { Env } from "../env";
import { first, run } from "../db";
import { AppError, forbidden, invalid } from "../errors";
import { addMemberVerified, createServer } from "./servers";

export const LINK_MAX_AHEAD_S = 15 * 60;

export interface LumivaraLink {
  guild: string;
  name: string;
  role: "leader" | "member";
  exp: number;
  nonce: string;
  sig: string;
}

export function linkPayload(l: Omit<LumivaraLink, "sig">): string {
  return `v2\n${l.guild}\n${l.name}\n${l.role}\n${l.exp}\n${l.nonce}`;
}

export async function signLink(secret: string, l: Omit<LumivaraLink, "sig">): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(linkPayload(l)));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** ตรวจลิงก์: ไม่ตั้ง secret → link_not_configured · ลายเซ็นผิด → link_invalid · หมดอายุ → link_expired */
export async function verifyLumivaraLink(env: Pick<Env, "LUMIVARA_LINK_SECRET">, raw: Partial<Record<keyof LumivaraLink, unknown>>, nowMs = Date.now()): Promise<Omit<LumivaraLink, "sig">> {
  if (!env.LUMIVARA_LINK_SECRET) throw new AppError("link_not_configured", 503);
  const guild = String(raw.guild ?? "");
  const name = String(raw.name ?? "").trim();
  const role = raw.role === "leader" ? "leader" : raw.role === "member" ? "member" : null;
  const exp = Number(raw.exp);
  const sig = String(raw.sig ?? "").toLowerCase();
  const nonce = String(raw.nonce ?? "");
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(guild) || name.length < 1 || name.length > 60 || !role || !Number.isInteger(exp) ||
    !/^[0-9a-f]{64}$/.test(sig) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce)
  ) {
    throw invalid("link_invalid");
  }
  const expected = await signLink(env.LUMIVARA_LINK_SECRET, { guild, name, role, exp, nonce });
  if (!safeEqual(expected, sig)) throw forbidden("link_invalid");
  const now = Math.floor(nowMs / 1000);
  if (exp <= now) throw forbidden("link_expired");
  if (exp > now + LINK_MAX_AHEAD_S) throw forbidden("link_invalid");
  return { guild, name, role, exp, nonce };
}

/** ใช้ nonce ครั้งเดียว (เขียนตอนกดเข้า/สร้างเท่านั้น · เปิดดูหน้าไม่นับ) */
async function consumeNonce(ctx: Ctx, nonce: string, exp: number) {
  const r = await first<{ nonce: string }>(
    ctx.db,
    "INSERT INTO guild_link_nonces (nonce, used_at, exp) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING nonce",
    nonce,
    ctx.now(),
    exp,
  );
  if (!r) throw forbidden("link_used");
}

export async function cleanupNonces(ctx: Ctx) {
  await run(ctx.db, "DELETE FROM guild_link_nonces WHERE exp < ?", Math.floor(ctx.now() / 1000) - 60);
}

export async function guildState(ctx: Ctx, raw: Partial<Record<keyof LumivaraLink, unknown>>) {
  const link = await verifyLumivaraLink(ctx.env, raw, ctx.now());
  const g = await first<{ server_id: string; name: string }>(
    ctx.db,
    "SELECT l.server_id, s.name FROM guild_links l JOIN servers s ON s.id = l.server_id WHERE l.provider = 'lumivara' AND l.guild_id = ?",
    link.guild,
  );
  return {
    link: { guild: link.guild, name: link.name, role: link.role, exp: link.exp, nonce: link.nonce },
    used: !!(await first(ctx.db, "SELECT 1 AS x FROM guild_link_nonces WHERE nonce = ?", link.nonce)),
    serverId: g?.server_id ?? null,
    serverName: g?.name ?? null,
    isMember: g ? !!(await serverRole(ctx.db, g.server_id, ctx.userId)) : false,
  };
}

/** สมาชิกกิลด์ (ลิงก์เซ็นจากเกม) → เข้าเซิร์ฟเวอร์กิลด์ได้ตรง ไม่ต้องใช้โค้ดเชิญ */
export async function guildJoin(ctx: Ctx, raw: Partial<Record<keyof LumivaraLink, unknown>>) {
  await requireActive(ctx);
  const st = await guildState(ctx, raw);
  if (!st.serverId) throw new AppError("guild_server_missing", 404);
  if (st.isMember) return { serverId: st.serverId };
  await consumeNonce(ctx, st.link.nonce, st.link.exp);
  await addMemberVerified(ctx, st.serverId);
  return { serverId: st.serverId };
}

/** หัวกิลด์สร้างเซิร์ฟเวอร์จากแม่แบบ "กิลด์ Lumivara" (คลิกเดียว) */
export async function guildCreate(ctx: Ctx, raw: Partial<Record<keyof LumivaraLink, unknown>>) {
  const uid = await requireActive(ctx);
  const st = await guildState(ctx, raw);
  if (st.serverId) return { serverId: st.serverId, created: false };
  if (st.link.role !== "leader") throw forbidden("guild_leader_only");
  await consumeNonce(ctx, st.link.nonce, st.link.exp);
  const zone = (await first<{ country_zone: string }>(ctx.db, "SELECT country_zone FROM profiles WHERE id = ?", uid))?.country_zone ?? "global";
  const serverId = await createServer(ctx, { name: `กิลด์ ${st.link.name}`.slice(0, 60), country_zone: zone, template: "lumivara_guild" });
  try {
    await run(ctx.db, "INSERT INTO guild_links (provider, guild_id, server_id, created_by, created_at) VALUES ('lumivara', ?, ?, ?, ?)", st.link.guild, serverId, uid, ctx.now());
    return { serverId, created: true };
  } catch {
    // หัวกิลด์กดพร้อมกันสองครั้ง → ใช้อันที่ผูกไว้ก่อน ลบอันที่สร้างซ้ำ
    await run(ctx.db, "DELETE FROM servers WHERE id = ?", serverId);
    const g = await first<{ server_id: string }>(ctx.db, "SELECT server_id FROM guild_links WHERE provider = 'lumivara' AND guild_id = ?", st.link.guild);
    return { serverId: g!.server_id, created: false };
  }
}
