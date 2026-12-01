/**
 * API ทั้งหมด (/api/*) — รันใน Worker ก่อนส่งต่อให้ Next.js
 * ทุก endpoint เรียก services/* (ซึ่งตรวจสิทธิ์ผ่าน authz) เท่านั้น ห้าม query D1 ตรงในไฟล์นี้
 */
import { accountStatus, isActive, isAppAdmin, parseRoom, requireActive, requireRoom, requireUser, roomAccess, type ServerRole } from "./authz";
import { cleanupExpired, finishOAuth, startOAuth, type Provider } from "./auth/oauth";
import { consumeEmailToken, requestEmailLink } from "./auth/email";
import { createSession, destroySession } from "./auth/session";
import type { Ctx } from "./ctx";
import type { Env } from "./env";
import { AppError, forbidden, notFound } from "./errors";
import {
  checkCsrf,
  clearSessionCookies,
  errorResponse,
  json,
  loadRequest,
  readJson,
  sameOrigin,
  sessionCookies,
  siteOrigin,
  type RequestState,
} from "./http";
import { blockUser, listMyBlocks, unblockUser } from "./services/blocks";
import { invitePreview, listContacts, usageReport } from "./services/directory";
import * as Calls from "./services/calls";
import * as Games from "./services/games";
import * as Lfg from "./services/lfg";
import { guildCreate, guildJoin, guildState } from "./services/guild";
import { decideParentConsent, getParentRequest, getWithdrawInfo, myConsentStatus, purgeExpiredConsents, requestParentConsent, withdrawConsent } from "./services/consent";
import { createGroupDm, leaveGroupDm, listMyDms, renameGroupDm, startDm } from "./services/dm";
import { completeOnboarding, getMyProfile, getPublicProfile, listZones, updateMyProfile } from "./services/profiles";
import { adminHideMessage, listMyReports, reviewQueue, reviewReport, submitReport } from "./services/reports";
import { markRead, unreadRooms } from "./services/rooms";
import * as S from "./services/servers";
import { isPublicStickerKey, listStickerPacks } from "./services/stickers";
import { ATTACHMENT_MIME, MAX_FALLBACK_BYTES, MAX_UPLOAD_BYTES } from "@/realtime/protocol";
import { preflight, withSecurity } from "./security";

type Handler = (st: RequestState, req: Request, p: Record<string, string>, env: Env) => Promise<Response>;
interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  h: Handler;
}

const routes: Route[] = [];
function on(method: string, path: string, h: Handler) {
  const keys: string[] = [];
  const re = new RegExp(
    "^" +
      path.replace(/:(\w+)(\+)?/g, (_, k: string, plus: string) => {
        keys.push(k);
        return plus ? "(.+)" : "([^/]+)";
      }) +
      "$",
  );
  routes.push({ method, re, keys, h });
}

const ok = (data: unknown = { ok: true }) => json(data);
const body = <T>(req: Request) => readJson<T>(req);
const stub = (env: Env, room: string) => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room));

/** แปลง error จาก Durable Object (ข้าม RPC มาเป็น Error ธรรมดา) เป็น AppError */
const DO_ERRORS: Record<string, number> = {
  room_forbidden: 403, blocked: 403, forbidden: 403, rate_limited: 429, announcements_only: 403,
  invalid_attachment: 422, invalid_sticker: 422, empty_message: 422, content_too_long: 422,
  too_many_attachments: 422, file_too_large: 413, invalid_reply: 422, message_deleted: 422, room_mismatch: 422,
};
async function viaDo<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg in DO_ERRORS) throw new AppError(msg, DO_ERRORS[msg]);
    throw e;
  }
}

function redirect(location: string, cookies: string[] = []) {
  const h = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
}

async function afterLogin(ctx: Ctx, userId: string, next: string) {
  const s = await createSession(ctx, userId);
  const me = await getMyProfile({ ...ctx, userId });
  return redirect(me.onboarded_at ? next : `/onboarding?next=${encodeURIComponent(next)}`, sessionCookies(s.token, s.csrf, s.expires));
}

const PROVIDERS = new Set(["google", "discord"]);

// ───────── Auth ─────────
on("GET", "/api/auth/session", async (st) =>
  json({ user: st.ctx.userId ? await getMyProfile(st.ctx) : null, csrf: st.session?.csrf ?? null }),
);
on("GET", "/api/auth/:provider/start", async (st, req, p, env) => {
  if (!PROVIDERS.has(p.provider)) throw notFound();
  const url = await startOAuth(st.ctx, p.provider as Provider, siteOrigin(env, req), new URL(req.url).searchParams.get("next"));
  return redirect(url);
});
on("GET", "/api/auth/callback/:provider", async (st, req, p, env) => {
  if (!PROVIDERS.has(p.provider)) throw notFound();
  const q = new URL(req.url).searchParams;
  if (!q.get("code") || !q.get("state")) return redirect("/login?error=oauth");
  try {
    const r = await finishOAuth(st.ctx, p.provider as Provider, siteOrigin(env, req), q.get("code")!, q.get("state")!);
    await cleanupExpired(st.ctx);
    await purgeExpiredConsents(st.ctx);
    return afterLogin(st.ctx, r.userId, r.next);
  } catch (e) {
    return redirect(`/login?error=${e instanceof AppError ? e.code : "oauth"}`);
  }
});
on("POST", "/api/auth/email", async (st, req, _p, env) => {
  const b = await body<{ email: string; next?: string }>(req);
  return json(await requestEmailLink(st.ctx, String(b.email ?? ""), siteOrigin(env, req), b.next));
});
on("GET", "/api/auth/email/verify", async (st, req) => {
  try {
    const r = await consumeEmailToken(st.ctx, new URL(req.url).searchParams.get("token") ?? "");
    return afterLogin(st.ctx, r.userId, r.next);
  } catch {
    return redirect("/login?error=link_invalid");
  }
});
on("POST", "/api/auth/logout", async (st) => {
  await destroySession(st.ctx.db, st.token);
  const h = new Headers({ "Content-Type": "application/json" });
  for (const c of clearSessionCookies()) h.append("Set-Cookie", c);
  return new Response('{"ok":true}', { headers: h });
});

// ───────── ความยินยอมผู้ปกครอง (#esport-age) ─────────
on("GET", "/api/consent", async (st) => (requireUser(st.ctx), json(await myConsentStatus(st.ctx))));
on("POST", "/api/consent/request", async (st, req, _p, env) => {
  const b = await body<{ parent_email: string }>(req);
  return json(await requestParentConsent(st.ctx, String(b.parent_email ?? ""), siteOrigin(env, req)));
});
// หน้าผู้ปกครอง: ไม่ต้องล็อกอิน (ยืนยันด้วย token ในลิงก์อีเมล)
on("GET", "/api/consent/parent", async (st, req) => json(await getParentRequest(st.ctx, new URL(req.url).searchParams.get("token") ?? "")));
on("POST", "/api/consent/parent", async (st, req, _p, env) => {
  const b = await body<{ token: string; decision: "grant" | "deny"; version: string; locale: "th" | "en" }>(req);
  if (b.decision !== "grant" && b.decision !== "deny") throw new AppError("invalid_decision", 422);
  return json(await decideParentConsent(st.ctx, String(b.token ?? ""), b.decision, String(b.version ?? ""), b.locale, siteOrigin(env, req)));
});
on("GET", "/api/consent/withdraw", async (st, req) => json(await getWithdrawInfo(st.ctx, new URL(req.url).searchParams.get("token") ?? "")));
on("POST", "/api/consent/withdraw", async (st, req) => (await withdrawConsent(st.ctx, String((await body<{ token: string }>(req)).token ?? "")), ok()));

// ───────── โปรไฟล์ ─────────
on("GET", "/api/zones", async (st) => json(await listZones(st.ctx)));
on("GET", "/api/me", async (st) => json(await getMyProfile(st.ctx)));
on("POST", "/api/me/onboarding", async (st, req) => json(await completeOnboarding(st.ctx, await body(req))));
on("PATCH", "/api/me", async (st, req) => json(await updateMyProfile(st.ctx, await body(req))));
on("GET", "/api/users/:id", async (st, _r, p) => json(await getPublicProfile(st.ctx, p.id)));

// ───────── เซิร์ฟเวอร์ ─────────
on("GET", "/api/servers", async (st) => json(await S.listMyServers(st.ctx)));
on("POST", "/api/servers", async (st, req) => json({ id: await S.createServer(st.ctx, await body(req)) }, 201));
on("GET", "/api/discover", async (st, req) => json(await S.discoverServers(st.ctx, new URL(req.url).searchParams.get("zone"))));
on("GET", "/api/servers/:id", async (st, _r, p) => json(await S.getServer(st.ctx, p.id)));
on("PATCH", "/api/servers/:id", async (st, req, p) => (await S.updateServer(st.ctx, p.id, await body(req)), ok()));
on("DELETE", "/api/servers/:id", async (st, _r, p) => (await S.deleteServer(st.ctx, p.id), ok()));
on("POST", "/api/servers/:id/join", async (st, _r, p) => json({ id: await S.joinDiscoverableServer(st.ctx, p.id) }));
on("POST", "/api/servers/:id/leave", async (st, _r, p) => (await S.leaveServer(st.ctx, p.id), ok()));
on("GET", "/api/servers/:id/members", async (st, _r, p) => json(await S.listMembers(st.ctx, p.id)));
on("PATCH", "/api/servers/:id/members/:uid", async (st, req, p) =>
  (await S.setMemberRole(st.ctx, p.id, p.uid, (await body<{ role: "admin" | "member" }>(req)).role), ok()),
);
on("DELETE", "/api/servers/:id/members/:uid", async (st, _r, p) => (await S.kickMember(st.ctx, p.id, p.uid), ok()));
on("PATCH", "/api/servers/:id/me", async (st, req, p) =>
  (await S.setMyNickname(st.ctx, p.id, (await body<{ nickname: string | null }>(req)).nickname), ok()),
);
on("GET", "/api/servers/:id/invites", async (st, _r, p) => json(await S.listInvites(st.ctx, p.id)));
on("POST", "/api/servers/:id/invites", async (st, req, p) => json({ code: await S.createInvite(st.ctx, p.id, await body(req)) }, 201));
on("DELETE", "/api/invites/:code", async (st, _r, p) => (await S.revokeInvite(st.ctx, p.code), ok()));
on("GET", "/api/invites/:code", async (st, _r, p) => json(await invitePreview(st.ctx, p.code)));
on("GET", "/api/contacts", async (st) => json(await listContacts(st.ctx)));
on("GET", "/api/admin/usage", async (st) => json(await usageReport(st.ctx)));
on("GET", "/api/admin/media", async (st) => json(await Calls.mediaReport(st.ctx)));
// ───────── เกม / LFG / กิลด์ (#esport-p3) ─────────
on("GET", "/api/games", async (st, req) => json(await Games.listCatalog(st.ctx, new URL(req.url).searchParams.get("q"))));
on("GET", "/api/games/ranking", async (st, req) => json(await Games.zoneRanking(st.ctx, new URL(req.url).searchParams.get("zone") ?? "th")));
on("GET", "/api/games/affiliates", async (st) => json(await Games.affiliateGames(st.ctx)));
on("GET", "/api/games/:slug", async (st, req, p) => json(await Games.gamePage(st.ctx, p.slug, new URL(req.url).searchParams.get("zone") ?? "th")));
on("POST", "/api/games/:slug/join-group", async (st, req, p) => json({ id: await Games.joinGameGroup(st.ctx, p.slug, (await body<{ zone: string }>(req)).zone) }));
on("GET", "/api/me/games", async (st) => json(await Games.myGames(st.ctx)));
on("PUT", "/api/me/playing", async (st, req) => (await Games.setPlaying(st.ctx, (await body<{ game_id: string | null }>(req)).game_id ?? null), ok()));
on("PUT", "/api/me/favorites", async (st, req) => (await Games.setFavorites(st.ctx, (await body<{ game_ids: string[] }>(req)).game_ids ?? []), ok()));
on("GET", "/api/servers/:id/events", async (st, _r, p) => json(await Games.listServerEvents(st.ctx, p.id)));
on("POST", "/api/servers/:id/events", async (st, req, p) => json({ id: await Games.createEvent(st.ctx, p.id, await body(req)) }, 201));
on("DELETE", "/api/events/:id", async (st, _r, p) => (await Games.deleteEvent(st.ctx, p.id), ok()));
on("GET", "/api/lfg", async (st, req) => {
  const q = new URL(req.url).searchParams;
  return json(await Lfg.listLfg(st.ctx, q.get("game") ?? "", q.get("zone") ?? "th"));
});
on("POST", "/api/lfg", async (st, req) => json({ id: await Lfg.createLfg(st.ctx, await body(req)) }, 201));
on("POST", "/api/lfg/:id/join", async (st, _r, p) => json(await Lfg.joinLfg(st.ctx, p.id)));
on("POST", "/api/lfg/:id/group", async (st, _r, p) => json(await Lfg.lfgGroup(st.ctx, p.id)));
on("GET", "/api/lfg/:id/joiners", async (st, _r, p) => json(await Lfg.lfgJoiners(st.ctx, p.id)));
on("POST", "/api/lfg/:id/close", async (st, _r, p) => (await Lfg.closeLfg(st.ctx, p.id), ok()));
on("POST", "/api/lumivara/link", async (st, req) => {
  const b = await body<{ guild?: unknown; name?: unknown; role?: unknown; exp?: unknown; sig?: unknown; action?: string }>(req);
  if (b.action === "join") return json(await guildJoin(st.ctx, b));
  if (b.action === "create") return json(await guildCreate(st.ctx, b));
  return json(await guildState(st.ctx, b));
});

// ───────── โทร (#esport-p2) · signaling 1:1 อยู่ใน WebSocket ของห้อง DM ─────────
on("GET", "/api/calls/config", async (st) => json(await Calls.getCallConfig(st.ctx)));
on("GET", "/api/calls/ice", async (st, req) => json(await Calls.callIce(st.ctx, new URL(req.url).searchParams.get("room") ?? "")));
on("POST", "/api/calls/voice/join", async (st, req) => json(await Calls.voiceJoin(st.ctx, (await body<{ room: string }>(req)).room)));
on("POST", "/api/calls/voice/publish", async (st, req) => json(await Calls.voicePublish(st.ctx, await body(req))));
on("POST", "/api/calls/voice/pull", async (st, req) => json(await Calls.voicePull(st.ctx, await body(req))));
on("POST", "/api/calls/voice/renegotiate", async (st, req) => json(await Calls.voiceRenegotiate(st.ctx, await body(req))));
on("POST", "/api/calls/voice/unpublish", async (st, req) => json(await Calls.voiceUnpublish(st.ctx, await body(req))));
on("POST", "/api/calls/voice/leave", async (st, req) => json(await Calls.voiceLeave(st.ctx, (await body<{ room: string }>(req)).room)));
on("POST", "/api/invites/:code/join", async (st, _r, p) => json({ id: await S.joinServer(st.ctx, p.code) }));
on("GET", "/api/servers/:id/roles", async (st, _r, p) => json(await S.listRoles(st.ctx, p.id)));
on("PATCH", "/api/servers/:id/roles/:key", async (st, req, p) =>
  (await S.updateRole(st.ctx, p.id, p.key as ServerRole, await body(req)), ok()),
);
on("GET", "/api/servers/:id/channels", async (st, _r, p) => json(await S.listChannels(st.ctx, p.id)));
on("POST", "/api/servers/:id/channels", async (st, req, p) => json({ id: await S.createChannel(st.ctx, p.id, await body(req)) }, 201));
on("PATCH", "/api/channels/:id", async (st, req, p) => (await S.updateChannel(st.ctx, p.id, await body(req)), ok()));
on("DELETE", "/api/channels/:id", async (st, _r, p) => (await S.deleteChannel(st.ctx, p.id), ok()));

// ───────── DM / บล็อก ─────────
on("GET", "/api/dms", async (st) => json(await listMyDms(st.ctx)));
on("POST", "/api/dms", async (st, req) => json({ id: await startDm(st.ctx, (await body<{ user_id: string }>(req)).user_id) }));
on("POST", "/api/dms/group", async (st, req) => {
  const b = await body<{ user_ids: string[]; name?: string }>(req);
  return json({ id: await createGroupDm(st.ctx, b.user_ids ?? [], b.name) }, 201);
});
on("PATCH", "/api/dms/:id", async (st, req, p) => (await renameGroupDm(st.ctx, p.id, (await body<{ name: string | null }>(req)).name), ok()));
on("POST", "/api/dms/:id/leave", async (st, _r, p) => (await leaveGroupDm(st.ctx, p.id), ok()));
on("GET", "/api/blocks", async (st) => json(await listMyBlocks(st.ctx)));
on("PUT", "/api/blocks/:uid", async (st, _r, p) => (await blockUser(st.ctx, p.uid), ok()));
on("DELETE", "/api/blocks/:uid", async (st, _r, p) => (await unblockUser(st.ctx, p.uid), ok()));

// ───────── ห้อง / ข้อความ ─────────
on("GET", "/api/unread", async (st) => json(await unreadRooms(st.ctx)));
on("POST", "/api/rooms/:room/read", async (st, _r, p) => (await markRead(st.ctx, p.room), ok()));
on("GET", "/api/rooms/:room/messages", async (st, req, p, env) => {
  const a = await requireRoom(st.ctx, p.room);
  const before = Number(new URL(req.url).searchParams.get("before")) || null;
  return json(await viaDo(stub(env, a.room).historyFor(a.room, st.ctx.userId!, before)));
});
on("POST", "/api/rooms/:room/messages", async (st, req, p, env) => {
  const a = await requireRoom(st.ctx, p.room);
  await requireActive(st.ctx);
  return json(await viaDo(stub(env, a.room).sendMessage(a.room, st.ctx.userId!, await body(req))), 201);
});

// ───────── สติกเกอร์ / รายงาน / คิวรีวิว ─────────
on("GET", "/api/stickers", async (st) => json(await listStickerPacks(st.ctx)));
on("POST", "/api/reports", async (st, req) => json({ id: await submitReport(st.ctx, await body(req)) }, 201));
on("GET", "/api/reports/mine", async (st) => json(await listMyReports(st.ctx)));
on("GET", "/api/admin/reports", async (st, req) =>
  json(await reviewQueue(st.ctx, (new URL(req.url).searchParams.get("status") ?? "open") as "open")),
);
on("PATCH", "/api/admin/reports/:id", async (st, req, p) => {
  const b = await body<{ status: "reviewing" | "actioned" | "dismissed"; note?: string }>(req);
  await reviewReport(st.ctx, p.id, b.status, b.note);
  return ok();
});
on("POST", "/api/admin/messages/hide", async (st, req) => {
  const b = await body<{ room: string; id: string }>(req);
  parseRoom(b.room);
  return json({ hidden: await adminHideMessage(st.ctx, b.room, b.id) });
});

// ───────── รูป (R2) ─────────
on("POST", "/api/upload", async (st, req, _p, env) => {
  const uid = await requireActive(st.ctx);
  const a = await requireRoom(st.ctx, new URL(req.url).searchParams.get("room") ?? "");
  if (!a.canPost) throw forbidden("blocked");
  const type = (req.headers.get("Content-Type") ?? "").split(";")[0].trim();
  const ext = ATTACHMENT_MIME[type];
  if (!ext) throw new AppError("unsupported_type", 415);
  // ไม่มี R2 → เก็บใน Durable Object ของห้อง (≤ 1 MB) ให้ทดสอบได้ก่อน Kelvin ตัดสินเรื่อง R2
  const max = env.MEDIA ? MAX_UPLOAD_BYTES : MAX_FALLBACK_BYTES;
  const len = Number(req.headers.get("Content-Length") ?? "0");
  if (len > max) throw new AppError("file_too_large", 413);
  const buf = await req.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > max) throw new AppError("file_too_large", 413);
  const key = `att/${a.kind}/${a.id}/${uid}/${crypto.randomUUID()}.${ext}`;
  if (env.MEDIA) await env.MEDIA.put(key, buf, { httpMetadata: { contentType: type } });
  else await viaDo(stub(env, a.room).putBlob(a.room, key, type, buf));
  return json({ key, url: `/api/media/${key}`, storage: env.MEDIA ? "r2" : "fallback" }, 201);
});
on("GET", "/api/media/:key+", async (st, _req, p, env) => {
  const key = decodeURIComponent(p.key);
  if (key.includes("..")) throw notFound();
  const headers = (type: string, cache: string) => ({
    "Content-Type": type,
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  });
  if (key.startsWith("att/")) {
    const [, kind, id] = key.split("/");
    const room = `${kind}:${id}`;
    const allowed = (await roomAccess(st.ctx.db, st.ctx.userId, room).catch(() => null)) || (await isAppAdmin(st.ctx.db, st.ctx.userId));
    if (!allowed) throw notFound();
    // รูปแนบเปลี่ยนไม่ได้ (key สุ่ม) → cache ใน browser นาน ลดคำขอซ้ำ
    const cache = "private, max-age=604800, immutable";
    if (env.MEDIA) {
      const obj = await env.MEDIA.get(key);
      if (obj) return new Response(obj.body, { headers: headers(obj.httpMetadata?.contentType ?? "application/octet-stream", cache) });
    }
    const blob = await stub(env, room).getBlob(key);
    if (!blob) throw notFound();
    return new Response(blob.data, { headers: headers(blob.type, cache) });
  }
  if (key.startsWith("stk/")) {
    if (!(await isPublicStickerKey(st.ctx.db, key))) throw notFound();
    if (!env.MEDIA) throw new AppError("storage_not_configured", 503);
    const obj = await env.MEDIA.get(key);
    if (!obj) throw notFound();
    return new Response(obj.body, { headers: headers(obj.httpMetadata?.contentType ?? "image/webp", "public, max-age=86400") });
  }
  throw notFound();
});

/** WebSocket ห้องแชท: ตรวจ Origin + session + สิทธิ์ห้อง แล้วส่งต่อ DO พร้อม header ที่ Worker ตั้งเอง */
async function realtime(st: RequestState, req: Request, room: string, env: Env): Promise<Response> {
  if (req.headers.get("Upgrade") !== "websocket") return json({ error: "expected_websocket" }, 426);
  if (!sameOrigin(env, req)) return json({ error: "csrf_origin" }, 403);
  if (!st.ctx.userId) return json({ error: "not_authenticated" }, 401);
  const a = await roomAccess(st.ctx.db, st.ctx.userId, room).catch(() => null);
  if (!a || !(await isActive(st.ctx.db, st.ctx.userId))) return json({ error: "room_forbidden" }, 403);
  const headers = new Headers({ Upgrade: "websocket", "x-eh-user": st.ctx.userId, "x-eh-room": a.room, "x-eh-mod": a.canModerate ? "1" : "0" });
  return stub(env, a.room).fetch(new Request("https://do/ws", { headers }));
}

/** บัญชีรอผู้ปกครองยินยอม/ถูกระงับ ใช้ได้เฉพาะ endpoint เหล่านี้ (หน้ารอยืนยัน) */
const LIMITED_ALLOW = [/^\/api\/auth\//, /^\/api\/consent(\/|$)/, /^\/api\/zones$/, /^\/api\/me$/];

/** คืน null ถ้าไม่ใช่ /api/* (ให้ Next.js จัดการ) */
export async function handleApi(req: Request, env: Env): Promise<Response | null> {
  if (!new URL(req.url).pathname.startsWith("/api/")) return null;
  if (req.method === "OPTIONS") return preflight(env, req);
  return withSecurity(await routeApi(req, env), env, req, "api");
}

async function routeApi(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  try {
    const st = await loadRequest(env, req);
    const rt = url.pathname.match(/^\/api\/rt\/([^/]+)$/);
    if (rt && req.method === "GET") return await realtime(st, req, decodeURIComponent(rt[1]), env);
    const csrf = checkCsrf(env, req, st);
    if (csrf) throw csrf;
    const allowedWhileLimited =
      LIMITED_ALLOW.some((r) => r.test(url.pathname)) && !(url.pathname === "/api/me" && req.method !== "GET");
    if (st.ctx.userId && !allowedWhileLimited) {
      const status = await accountStatus(st.ctx.db, st.ctx.userId);
      if (status === "pending_consent") throw new AppError("parental_consent_required", 403);
      if (status === "suspended") throw new AppError("account_suspended", 403);
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = url.pathname.match(r.re);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return await r.h(st, req, params, env);
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    return errorResponse(e);
  }
}
