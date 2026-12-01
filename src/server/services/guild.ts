/**
 * ลิงก์ "คุยกับกิลด์บน Arena" จากเกม Lumivara (#esport-p3 ข้อ 8) — สเปกฝั่งเกม: docs/lumivara-link.md
 * payload ที่เซ็น: "v1\n<guild>\n<name>\n<role>\n<exp>" ด้วย HMAC-SHA256(LUMIVARA_LINK_SECRET) เป็น hex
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
  sig: string;
}

export function linkPayload(l: Omit<LumivaraLink, "sig">): string {
  return `v1\n${l.guild}\n${l.name}\n${l.role}\n${l.exp}`;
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
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(guild) || name.length < 1 || name.length > 60 || !role || !Number.isInteger(exp) || !/^[0-9a-f]{64}$/.test(sig)) {
    throw invalid("link_invalid");
  }
  const expected = await signLink(env.LUMIVARA_LINK_SECRET, { guild, name, role, exp });
  if (!safeEqual(expected, sig)) throw forbidden("link_invalid");
  const now = Math.floor(nowMs / 1000);
  if (exp <= now) throw forbidden("link_expired");
  if (exp > now + LINK_MAX_AHEAD_S) throw forbidden("link_invalid");
  return { guild, name, role, exp };
}

export async function guildState(ctx: Ctx, raw: Partial<Record<keyof LumivaraLink, unknown>>) {
  const link = await verifyLumivaraLink(ctx.env, raw, ctx.now());
  const g = await first<{ server_id: string; name: string }>(
    ctx.db,
    "SELECT l.server_id, s.name FROM guild_links l JOIN servers s ON s.id = l.server_id WHERE l.provider = 'lumivara' AND l.guild_id = ?",
    link.guild,
  );
  return {
    link: { guild: link.guild, name: link.name, role: link.role },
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
  await addMemberVerified(ctx, st.serverId);
  return { serverId: st.serverId };
}

/** หัวกิลด์สร้างเซิร์ฟเวอร์จากแม่แบบ "กิลด์ Lumivara" (คลิกเดียว) */
export async function guildCreate(ctx: Ctx, raw: Partial<Record<keyof LumivaraLink, unknown>>) {
  const uid = await requireActive(ctx);
  const st = await guildState(ctx, raw);
  if (st.serverId) return { serverId: st.serverId, created: false };
  if (st.link.role !== "leader") throw forbidden("guild_leader_only");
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
