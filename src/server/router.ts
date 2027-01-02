/**
 * API ทั้งหมด (/api/*) — รันใน Worker ก่อนส่งต่อให้ Next.js
 * ทุก endpoint เรียก services/* (ซึ่งตรวจสิทธิ์ผ่าน authz) เท่านั้น ห้าม query D1 ตรงในไฟล์นี้
 */
import { stripImage } from "@/lib/strip-image";
import { accountStatus, isActive, isAppAdmin, parseRoom, requireActive, requireRoom, requireUser, roomAccess, type ServerRole } from "./authz";
import { cleanupExpired, finishOAuth, startOAuth, type Provider } from "./auth/oauth";
import { SSO_COOKIE, clearSsoCookie, consumeSsoState, finishSso, shellOrigin, ssoEnabled, ssoStateCookie, startSso } from "./auth/sso";
import { consumeEmailToken, requestEmailLink } from "./auth/email";
import { fromAcceptLanguage, isLocale } from "@/i18n/dict";
import { createSession, destroySession } from "./auth/session";
import { previewLogin, previewLoginEnabled } from "./auth/preview-login";
import { REVIEWER_FLAG_COOKIE, REVIEWER_SESSION_TTL_MS, clearReviewerFlagCookie, reviewerFlagCookie } from "./auth/reviewer-emails";
import { issueReviewerCode } from "./auth/sso-reviewer";
import { disableReviewerLogin, reviewerAdminStatus, reviewerLogin, reviewerLoginEnabled, rotateReviewerPassword } from "./auth/reviewer-login";
import { exportTraffic, recordSessionEnd, recordSessionStart, syncSuperAdmin } from "./safety/traffic";
import type { SafetyLang } from "./safety/filter";
import * as Mod from "./services/moderation";
import * as Safety from "./services/safety-admin";
import { recordServerError } from "./services/safety-admin";
import { deleteMyAccount, exportMyData } from "./services/privacy";
import { mediaKeyForToken, registerMediaToken } from "./services/media";
import type { Ctx } from "./ctx";
import type { Env } from "./env";
import { AppError, forbidden, invalid, notFound } from "./errors";
import {
  checkCsrf,
  clearSessionCookies,
  cookieValue,
  langCookie,
  langCookieValue,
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
import * as F from "./services/friends";
import { listChats, setFollow, setPin, shellUnread } from "./services/chats";
import { listContacts, usageReport } from "./services/directory";
import * as Calls from "./services/calls";
import * as Presence from "./services/presence";
import { hubOf, kickUser } from "./hub";
import * as Games from "./services/games";
import * as Lfg from "./services/lfg";
import * as Posts from "./services/posts";
import { guildCreate, guildJoin, guildState } from "./services/guild";
import { decideParentConsent, getParentRequest, getWithdrawInfo, myConsentStatus, purgeExpiredConsents, requestParentConsent, withdrawConsent } from "./services/consent";
import { addGroupMembers, createGroupDm, groupMembers, leaveGroupDm, removeGroupMember, listMyDms, renameGroupDm, startDm } from "./services/dm";
import { completeOnboarding, ensureLocale, getMyProfile, setBirthDate, setMyLocale, getPublicProfile, listZones, updateMyProfile } from "./services/profiles";
import { adminHideMessage, listMyReports, reviewQueue, reviewReport, submitReport } from "./services/reports";
import { markRead, unreadRooms } from "./services/rooms";
import * as S from "./services/servers";
import { serverToGroup } from "./services/server-to-group";
import { isPublicStickerKey, listStickerPacks } from "./services/stickers";
import { ATTACHMENT_MIME, MAX_FALLBACK_BYTES, MAX_UPLOAD_BYTES } from "@/realtime/protocol";
import { allowedOrigin, preflight, withSecurity } from "./security";
import { isExtraWebOrigin } from "@/lib/web-origins";
import * as PS from "./services/profile-settings";
import * as Push from "./services/push";
import * as TestCall from "./services/test-call";
import * as TestCallResults from "./services/test-call-results";
import * as Files from "./services/files";
import * as Forward from "./services/forward";
import * as Contacts from "./services/contacts";
import * as Live from "./services/live";
import { whoReacted } from "./services/reactions";
import { listStars, setStar } from "./services/stars";
import { searchRoom } from "./services/chat-search";
import { roomMedia } from "./services/room-media";
import * as Support from "./services/support";
import * as Assistant from "./services/assistant";
import * as SupportVoice from "./services/support-voice";
import * as ClientErrors from "./services/client-errors";
import * as Video from "./services/video";
import * as Report from "./services/report-problem";
import * as AdminReports from "./services/admin-reports";
import * as ReportReply from "./services/report-reply";
import * as FcmHealth from "./services/fcm-health";
import * as ReportDedupe from "./services/report-dedupe";
import * as SupportMedia from "./services/support-media";
import * as Composer from "./services/composer";
import * as MapTiles from "./services/map-tiles";
import * as LinkPreview from "./services/link-preview";
import * as SpeechLang from "./services/speech-lang";
import * as SttLab from "./services/stt-lab";
import * as SttAlert from "./services/stt-alert";
import * as SttStats from "./services/stt-stats";
import * as SttPairs from "./services/stt-pairs";
import { userTotal } from "./services/user-total";
import { VOICE_TYPES, detectVoice, FILE_TYPES } from "./files/detect";
import { BASE_PATH, withBase } from "@/lib/base-path";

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
  timed_out: 403, blocked_link: 422,
  invalid_attachment: 422, invalid_sticker: 422, empty_message: 422, content_too_long: 422,
  too_many_attachments: 422, file_too_large: 413, transcribe_quota: 429, transcribe_user_limit: 429, file_expired: 410, ai_failed: 502, ai_not_configured: 503, invalid_reply: 422, invalid_kind: 422, photo_expired: 422, search_too_short: 422, search_limit: 429, search_unavailable: 503, message_deleted: 422, room_mismatch: 422,
  not_voice_owner: 403, transcript_missing: 409, transcript_edited: 409, transcribe_redo_limit: 429, invalid_text: 422,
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
  const h = new Headers({ Location: withBase(location), "Cache-Control": "no-store" }); // หน้าเว็บอยู่ใต้ /chat (#arena-chat-same-origin)
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
}

async function afterLogin(ctx: Ctx, userId: string, next: string, req: Request, opts: { reviewer?: boolean } = {}) {
  const s = await createSession(ctx, userId, opts.reviewer ? REVIEWER_SESSION_TTL_MS : undefined); // ผู้ตรวจ Play = เซสชัน 1 วัน (#reviewer-contract-v2)
  await recordSessionStart(ctx, s.token, userId, req);
  await syncSuperAdmin(ctx, userId);
  const me = await getMyProfile({ ...ctx, userId });
  // ภาษาที่บันทึกในโปรไฟล์ → cookie lang (อุปกรณ์ใหม่ได้ภาษาเดิม)
  const cookies = sessionCookies(s.token, s.csrf, s.expires);
  if (me.locale) cookies.push(langCookie(me.locale, new URL(req.url).origin === shellOrigin(ctx.env)));
  // แถบ "บัญชีผู้ตรวจ" (#reviewer-banner): ตั้งเมื่อเป็นผู้ตรวจ · ล้างเมื่อคนอื่นล็อกอินต่อบนเครื่องเดียวกัน
  if (opts.reviewer) cookies.push(reviewerFlagCookie());
  else if (cookieValue(req, REVIEWER_FLAG_COOKIE)) cookies.push(clearReviewerFlagCookie());
  return redirect(me.onboarded_at ? next : `/onboarding?next=${encodeURIComponent(next)}`, cookies);
}

const PROVIDERS = new Set(["google"]);

// ───────── Auth ─────────
on("GET", "/api/auth/session", async (st) =>
  json({ user: st.ctx.userId ? await getMyProfile(st.ctx) : null, csrf: st.session?.csrf ?? null }),
);
// ล็อกอินเดียวผ่าน shell (#arena-sso-routes) — ต้องลงทะเบียนก่อน :provider · ไม่มี key = 404
on("GET", "/api/auth/sso/start", async (st, req, _p, env) => {
  if (!ssoEnabled(env)) throw notFound();
  // #arena-chat-same-origin: เปิดจาก app.aaiixz.com/chat → cookie state อยู่ที่ app.aaiixz.com → ขอ shell ส่งกลับมาที่ /chat ของ origin เดียวกัน
  const own = new URL(req.url).origin;
  // #chat-domain: เริ่มที่ chat.aaiixz.com → cookie state อยู่ที่นั่น → ขอกลับมา callback ของ chat (shell มีรายการคงที่) · arena = ไม่ส่ง return_to เหมือนเดิม
  const cb = own === shellOrigin(env) ? `${own}${BASE_PATH}/api/auth/sso/callback` : isExtraWebOrigin(env, own) ? `${own}/api/auth/sso/callback` : null;
  const r = await startSso(st.ctx, new URL(req.url).searchParams.get("next"), cb);
  return redirect(r.url, [ssoStateCookie(r.state)]);
});
on("GET", "/api/auth/sso/callback", async (st, req, _p, env) => {
  if (!ssoEnabled(env)) throw notFound();
  const q = new URL(req.url).searchParams;
  // ลำดับตามสัญญา shell: ① state (ลบแถว + ล้าง cookie ทุกกรณี) ② error=unavailable ③–⑦ code → ล็อกอิน
  try {
    const next = await consumeSsoState(st.ctx, q.get("state"), cookieValue(req, SSO_COOKIE));
    // #chat-domain: shell ปิด SSO อยู่ → ปุ่ม Google ที่ chat ไปหา Google ตรง ๆ แทน (ไม่วนกลับมา SSO)
    if (q.get("error") === "unavailable" && isExtraWebOrigin(env, new URL(req.url).origin)) return redirect(`/api/auth/google/start?direct=1&next=${encodeURIComponent(next)}`, [clearSsoCookie()]);
    if (q.get("error")) return redirect("/login", [clearSsoCookie()]);
    if (!q.get("code")) throw invalid("sso_invalid");
    const userId = await finishSso(st.ctx, q.get("code")!, q.get("state")!, next);
    await cleanupExpired(st.ctx);
    const res = await afterLogin(st.ctx, userId, next, req);
    res.headers.append("Set-Cookie", clearSsoCookie());
    return res;
  } catch (e) {
    const c = e instanceof AppError && ["sso_expired", "signup_ip_limit"].includes(e.code) ? e.code : "sso";
    return redirect(`/login?error=${c}`, [clearSsoCookie()]);
  }
});
on("GET", "/api/auth/:provider/start", async (st, req, p, env) => {
  if (!PROVIDERS.has(p.provider)) throw notFound();
  // app.aaiixz.com/chat: redirect_uri ของ Google ลงทะเบียนไว้ที่ arena.aaiixz.com เท่านั้น → origin ของ shell ล็อกอินผ่าน SSO ของ shell
  // #chat-domain (Kelvin เลือก ก): chat.aaiixz.com ใช้ SSO ของ shell เช่นกัน → ล็อกอินในแอปอยู่แล้ว = กดครั้งเดียวไม่ต้องเลือกบัญชี · ?direct=1 = ไป Google ตรง
  const at = new URL(req.url);
  if ((at.origin === shellOrigin(env) || (isExtraWebOrigin(env, at.origin) && at.searchParams.get("direct") !== "1")) && ssoEnabled(env)) {
    const next = at.searchParams.get("next");
    return redirect(`/api/auth/sso/start${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  }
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
    return afterLogin(st.ctx, r.userId, r.next, req);
  } catch (e) {
    return redirect(`/login?error=${e instanceof AppError ? e.code : "oauth"}`);
  }
});
on("POST", "/api/auth/email", async (st, req, _p, env) => {
  const b = await body<{ email: string; next?: string }>(req);
  return json(await requestEmailLink(st.ctx, String(b.email ?? ""), siteOrigin(env, req), b.next, langCookieValue(req) ?? fromAcceptLanguage(req.headers.get("accept-language"))));
});
on("GET", "/api/auth/email/verify", async (st, req) => {
  try {
    const r = await consumeEmailToken(st.ctx, new URL(req.url).searchParams.get("token") ?? "");
    return afterLogin(st.ctx, r.userId, r.next, req);
  } catch (e) {
    return redirect(`/login?error=${e instanceof AppError && e.code === "signup_ip_limit" ? e.code : "link_invalid"}`);
  }
});
// ล็อกอินทดสอบเฉพาะ preview (ไม่มี OAuth/Resend) — ปิดเสมอบน arena.aaiixz.com
on("GET", "/api/auth/preview-login", async (st, req) => {
  // #preview-test-account: production = 404 (ไม่บอกแม้แต่ว่ามี)
  if (!previewLoginEnabled(st.ctx.env, new URL(req.url).host)) throw notFound();
  return json({ enabled: true });
});
on("POST", "/api/auth/preview-login", async (st, req) => {
  const b = await body<{ email?: string; secret?: string; next?: string }>(req);
  const userId = await previewLogin(st.ctx, req, b);
  const res = await afterLogin(st.ctx, userId, typeof b.next === "string" && b.next.startsWith("/") && !b.next.startsWith("//") ? b.next : "/", req);
  const h = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const c of res.headers.getSetCookie()) h.append("Set-Cookie", c);
  return new Response(JSON.stringify({ next: res.headers.get("Location") }), { headers: h });
});
// #reviewer-login: ผู้ตรวจ Google Play (อีเมล+รหัสผ่าน) · ปิด = 404 ไม่บอกว่ามี · rate limit/ล็อก/แจ้งเตือนอยู่ใน auth/reviewer-login.ts
on("GET", "/api/auth/reviewer-login", async (st) => {
  if (!(await reviewerLoginEnabled(st.ctx))) throw notFound();
  return json({ enabled: true });
});
on("POST", "/api/auth/reviewer-login", async (st, req, _p, env) => {
  const b = await body<{ email?: string; password?: string }>(req);
  const userId = await reviewerLogin(st.ctx, b);
  const res = await afterLogin(st.ctx, userId, "/home", req, { reviewer: true });
  const h = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const c of res.headers.getSetCookie()) h.append("Set-Cookie", c);
  let next = res.headers.get("Location");
  // เซสชัน shell ของผู้ตรวจ: เปิดเมื่อ REVIEWER_SHELL_SSO=on (shell ทำ endpoint ตามสัญญาแล้ว) + มี SSO_SHARED_KEY · ปิด/ไม่พร้อม = เซสชันแชทอย่างเดียว
  const shell = shellOrigin(env);
  if (next && env.REVIEWER_SHELL_SSO === "on" && shell && ssoEnabled(env)) {
    const code = await issueReviewerCode(env, shell, userId, String(b.email ?? "").trim().toLowerCase(), st.ctx.now());
    const u = new URL("/_shell/sso/reviewer", shell);
    u.searchParams.set("code", code);
    u.searchParams.set("next", next);
    next = u.toString();
  }
  return new Response(JSON.stringify({ next }), { headers: h });
});
on("POST", "/api/auth/logout", async (st, _req, _p, env) => {
  await recordSessionEnd(st.ctx, st.token);
  await destroySession(st.ctx.db, st.token);
  if (st.ctx.userId) await kickUser(env, st.ctx.userId, "logout"); // แท็บอื่นต่อใหม่เองถ้ายังล็อกอินอยู่
  // ล้าง Cache Storage ของเครื่องนี้ด้วย (#esport-instant · หน้าเก็บของผู้ใช้) — IndexedDB แอปล้างเอง (ไม่ใช้ "storage" เพราะจะลบการแจ้งเตือน)
  const h = new Headers({ "Content-Type": "application/json", "Clear-Site-Data": '"cache"' });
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
on("POST", "/api/me/onboarding", async (st, req) => {
  const b = await body<Parameters<typeof completeOnboarding>[1]>(req);
  // #arena-no-age-step-ก: ไม่มีช่องติ๊กแล้ว — การเข้าใช้ (บรรทัดใต้ปุ่มเข้าสู่ระบบ) = ยืนยันอายุ + ยอมรับ (completeOnboarding บันทึกเวอร์ชันให้)
  const me = await completeOnboarding(st.ctx, b);
  // ภาษา: เคยเลือก (cookie) → Accept-Language → โซน
  const locale = await ensureLocale(st.ctx, { cookie: langCookieValue(req), acceptLanguage: req.headers.get("accept-language") });
  return json({ ...me, locale }, 200, { "Set-Cookie": langCookie(locale, new URL(req.url).origin === shellOrigin(st.ctx.env)) });
});
// #arena-age-jit-ก: แผ่นกรอกวันเกิด (ครั้งแรกที่จะใช้ฟีเจอร์ที่ต้องรู้อายุ) · ตั้งได้ครั้งเดียว
on("POST", "/api/me/birth-date", async (st, req) => json(await setBirthDate(st.ctx, String((await body<{ birth_date?: string }>(req)).birth_date ?? ""))));
on("PUT", "/api/me/locale", async (st, req) => {
  const locale = await setMyLocale(st.ctx, String((await body<{ locale?: string }>(req)).locale ?? ""));
  return json({ locale }, 200, { "Set-Cookie": langCookie(locale, new URL(req.url).origin === shellOrigin(st.ctx.env)) });
});
on("GET", "/api/me/speech-lang", async (st) => json(await SpeechLang.mySpeechLang(st.ctx)));
on("PUT", "/api/me/speech-lang", async (st, req) => json(await SpeechLang.setSpeechLang(st.ctx, (await body<{ lang?: string | null }>(req)).lang ?? null)));
on("PATCH", "/api/me", async (st, req) => json(await updateMyProfile(st.ctx, await body(req))));
on("GET", "/api/users/:id", async (st, _r, p) => json(await getPublicProfile(st.ctx, p.id)));

// ───────── เซิร์ฟเวอร์ ─────────
// #chat-simple (issue #247): เลิกระบบเซิร์ฟเวอร์ · เกม · ชวนเข้าตี้ → ทางสร้าง/ค้นหา/เข้าร่วมตอบ 410 ทุกคน
// ห้องเดิมใช้ต่อได้ (อ่าน ส่ง ออก ดูแลห้อง) · service เดิมยังอยู่เพราะห้องเดิม บัญชีผู้ตรวจ Play และกิลด์ใช้
for (const [m, p] of [
  ["POST", "/api/servers"],
  ["GET", "/api/discover"],
  ["POST", "/api/servers/:id/join"],
  ["POST", "/api/servers/:id/invites"],
  ["GET", "/api/invites/:code"],
  ["POST", "/api/invites/:code/join"],
  ["POST", "/api/games/:slug/join-group"],
  ["PUT", "/api/me/playing"],
  ["PUT", "/api/me/favorites"],
  ["PUT", "/api/me/game-handles/:game"],
  ["POST", "/api/lfg"],
  ["POST", "/api/lfg/:id/join"],
  ["POST", "/api/lfg/:id/group"],
  ["POST", "/api/posts/:id/join"],
  ["POST", "/api/posts/:id/close"],
] as const)
  on(m, p, async () => {
    throw new AppError("feature_closed", 410);
  });

on("GET", "/api/servers", async (st) => json(await S.listMyServers(st.ctx)));
on("GET", "/api/servers/:id", async (st, _r, p) => json(await S.getServer(st.ctx, p.id)));
on("PATCH", "/api/servers/:id", async (st, req, p) => (await S.updateServer(st.ctx, p.id, await body(req)), ok()));
on("DELETE", "/api/servers/:id", async (st, _r, p) => (await S.deleteServer(st.ctx, p.id), ok()));
on("POST", "/api/servers/:id/leave", async (st, _r, p) => (await S.leaveServer(st.ctx, p.id), ok()));
// #server-to-group: ห้องเดิม → กลุ่มแชท (เจ้าของเท่านั้น · กดซ้ำได้กลุ่มเดิม)
on("POST", "/api/servers/:id/to-group", async (st, _r, p) => json({ id: await serverToGroup(st.ctx, p.id) }));
on("GET", "/api/servers/:id/members", async (st, _r, p) => json(await S.listMembers(st.ctx, p.id)));
on("PATCH", "/api/servers/:id/members/:uid", async (st, req, p) =>
  (await S.setMemberRole(st.ctx, p.id, p.uid, (await body<{ role: "admin" | "member" }>(req)).role), ok()),
);
on("DELETE", "/api/servers/:id/members/:uid", async (st, _r, p) => (await S.kickMember(st.ctx, p.id, p.uid), ok()));
on("PATCH", "/api/servers/:id/me", async (st, req, p) =>
  (await S.setMyNickname(st.ctx, p.id, (await body<{ nickname: string | null }>(req)).nickname), ok()),
);
on("GET", "/api/servers/:id/invites", async (st, _r, p) => json(await S.listInvites(st.ctx, p.id)));
on("DELETE", "/api/invites/:code", async (st, _r, p) => (await S.revokeInvite(st.ctx, p.code), ok()));
on("GET", "/api/contacts", async (st) => json(await listContacts(st.ctx)));
on("GET", "/api/admin/usage", async (st) => json(await usageReport(st.ctx)));
on("GET", "/api/admin/media", async (st) => json(await Calls.mediaReport(st.ctx)));
// #reviewer-login: super admin สุ่มรหัสผู้ตรวจ (แสดงครั้งเดียว · no-store) / ปิด
on("GET", "/api/admin/reviewer-login", async (st) => json(await reviewerAdminStatus(st.ctx)));
on("POST", "/api/admin/reviewer-login/rotate", async (st) =>
  new Response(JSON.stringify(await rotateReviewerPassword(st.ctx)), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }),
);
on("DELETE", "/api/admin/reviewer-login", async (st) => (await disableReviewerLogin(st.ctx), ok()));
on("GET", "/api/admin/fcm-health", async (st) => json(await FcmHealth.fcmHealthForAdmin(st.ctx))); // #fcm-secret-smoke · super admin
on("POST", "/api/admin/fcm-dry-run", async (st) => json(await FcmHealth.fcmDryRunForAdmin(st.ctx))); // #fcm-dry-run-validation · super admin
// ───────── เกม / LFG / กิลด์ (#esport-p3) ─────────
on("GET", "/api/games", async (st, req) => json(await Games.listCatalog(st.ctx, new URL(req.url).searchParams.get("q"))));
on("GET", "/api/games/picker", async (st, req) => json(await Games.pickerCatalog(st.ctx, new URL(req.url).searchParams.get("zone") ?? "th")));
on("GET", "/api/games/ranking", async (st, req) => json(await Games.zoneRanking(st.ctx, new URL(req.url).searchParams.get("zone") ?? "th")));
on("GET", "/api/games/affiliates", async (st) => json(await Games.affiliateGames(st.ctx)));
on("GET", "/api/games/:slug", async (st, req, p) => json(await Games.gamePage(st.ctx, p.slug, new URL(req.url).searchParams.get("zone") ?? "th")));
on("GET", "/api/me/games", async (st) => json(await Games.myGames(st.ctx)));
on("GET", "/api/servers/:id/events", async (st, _r, p) => json(await Games.listServerEvents(st.ctx, p.id)));
on("POST", "/api/servers/:id/events", async (st, req, p) => json({ id: await Games.createEvent(st.ctx, p.id, await body(req)) }, 201));
on("DELETE", "/api/events/:id", async (st, _r, p) => (await Games.deleteEvent(st.ctx, p.id), ok()));
on("GET", "/api/lfg", async (st, req) => {
  const q = new URL(req.url).searchParams;
  return json(await Lfg.listLfg(st.ctx, q.get("game") ?? "", q.get("zone") ?? "th"));
});
on("GET", "/api/lfg/:id/joiners", async (st, _r, p) => json(await Lfg.lfgJoiners(st.ctx, p.id)));
on("POST", "/api/lfg/:id/close", async (st, _r, p) => (await Lfg.closeLfg(st.ctx, p.id), ok()));
on("POST", "/api/lumivara/link", async (st, req) => {
  const b = await body<{ guild?: unknown; name?: unknown; role?: unknown; exp?: unknown; nonce?: unknown; sig?: unknown; action?: string }>(req);
  if (b.action === "join") return json(await guildJoin(st.ctx, b));
  if (b.action === "create") return json(await guildCreate(st.ctx, b));
  return json(await guildState(st.ctx, b));
});

// ───────── โทร (#esport-p2) · signaling 1:1 อยู่ใน WebSocket ของห้อง DM ─────────
// ปฏิเสธสายจากจอสายเข้า (#esport-ring-groupcall) — ต้องเป็นสมาชิกห้อง + เป็นคนที่ถูกเรียก (DO ตรวจซ้ำ)
on("POST", "/api/calls/decline", async (st, req, _p, env) => {
  const uid = requireUser(st.ctx);
  const b = await body<{ room?: string; callId?: string }>(req);
  // #call-push-fcm: ปฏิเสธสายทดสอบ (โทรหาตัวเอง) จากแจ้งเตือน/แอป
  if (b.room === TestCall.TEST_CALL_ROOM) return json({ ok: !!(await TestCall.endTestCall(st.ctx, String(b.callId ?? ""), "declined").catch(() => null)) });
  const a = await requireRoom(st.ctx, String(b.room ?? ""));
  return json({ ok: await viaDo(stub(env, a.room).declineCall(a.room, uid, String(b.callId ?? "").slice(0, 64))) });
});
// #call-decline-path: แอป Android (APK ≤ 1.0.67 · arena-calls ChatApi.decline) ยิง POST /chat/api/call/decline {callId}
// จาก shell (Origin app.aaiixz.com · ไม่มี x-csrf-token → shellWriteOk) · หา room จาก call_invites ของตัวเอง แล้ว declineCall เดิม
// ไม่ใช่สายห้อง = ลองเป็นสายทดสอบ · ไม่พบ/ไม่ใช่ของตัวเอง = ok:false (ไม่ใช่ 500)
on("POST", "/api/call/decline", async (st, req, _p, env) => {
  const uid = requireUser(st.ctx);
  const callId = String((await body<{ callId?: unknown }>(req)).callId ?? "").slice(0, 64);
  if (!callId) return json({ ok: false });
  const room = await Presence.myInviteRoom(st.ctx, callId);
  if (!room) return json({ ok: !!(await TestCall.endTestCall(st.ctx, callId, "declined").catch(() => null)) });
  const a = await requireRoom(st.ctx, room).catch(() => null);
  if (!a) return json({ ok: false });
  return json({ ok: await viaDo(stub(env, a.room).declineCall(a.room, uid, callId)).catch(() => false) });
});
// สายเข้าจากหน้าอื่นในแอป (#esport-call-offline) — เฉพาะสายที่โทรหาตัวเอง
on("GET", "/api/calls/incoming", async (st) => json({ calls: await Presence.incomingCalls(st.ctx) }));
on("GET", "/api/calls/config", async (st) => json(await Calls.getCallConfig(st.ctx)));
on("GET", "/api/calls/ice", async (st, req) => json(await Calls.callIce(st.ctx, new URL(req.url).searchParams.get("room") ?? "")));
on("POST", "/api/calls/voice/join", async (st, req) => json(await Calls.voiceJoin(st.ctx, (await body<{ room: string }>(req)).room)));
on("POST", "/api/calls/voice/publish", async (st, req) => json(await Calls.voicePublish(st.ctx, await body(req))));
on("POST", "/api/calls/voice/pull", async (st, req) => json(await Calls.voicePull(st.ctx, await body(req))));
on("POST", "/api/calls/voice/renegotiate", async (st, req) => json(await Calls.voiceRenegotiate(st.ctx, await body(req))));
on("POST", "/api/calls/voice/unpublish", async (st, req) => json(await Calls.voiceUnpublish(st.ctx, await body(req))));
on("POST", "/api/calls/voice/leave", async (st, req) => json(await Calls.voiceLeave(st.ctx, (await body<{ room: string }>(req)).room)));
on("GET", "/api/servers/:id/roles", async (st, _r, p) => json(await S.listRoles(st.ctx, p.id)));
on("PATCH", "/api/servers/:id/roles/:key", async (st, req, p) =>
  (await S.updateRole(st.ctx, p.id, p.key as ServerRole, await body(req)), ok()),
);
on("GET", "/api/servers/:id/channels", async (st, _r, p) => json(await S.listChannels(st.ctx, p.id)));
on("POST", "/api/servers/:id/channels", async (st, req, p) => json({ id: await S.createChannel(st.ctx, p.id, await body(req)) }, 201));
on("PATCH", "/api/channels/:id", async (st, req, p) => (await S.updateChannel(st.ctx, p.id, await body(req)), ok()));
on("DELETE", "/api/channels/:id", async (st, _r, p) => (await S.deleteChannel(st.ctx, p.id), ok()));

// ───────── เพื่อน + รายการแชท (#esport-friends) ─────────
on("GET", "/api/chats", async (st) => json(await listChats(st.ctx)));
// #arena-unread-api: ตัวเลขยังไม่อ่านให้ shell app.aaiixz.com (CORS เฉพาะ SHELL_ORIGINS · security.ts) · ไม่มีเนื้อหาข้อความ
on("GET", "/api/shell/unread", async (st, _req, _p, env) => {
  if (!st.ctx.userId) return json({ error: "not_authenticated" }, 401);
  const uid = st.ctx.userId;
  const r = await shellUnread(st.ctx, (room, since) => stub(env, room).unreadCount(room, uid, since));
  return json(r);
});
// #chat-pin: ปัก/เลิกปักห้องในรายการแชท (สูงสุด 5 · เกิน = 422 pin_limit)
on("PUT", "/api/chats/pins", async (st, req) => {
  const b = await body<{ room: string; pinned: boolean }>(req);
  return json(await setPin(st.ctx, String(b.room ?? ""), b.pinned !== false));
});
on("PUT", "/api/follows", async (st, req) => {
  const b = await body<{ room: string; follow: boolean }>(req);
  await setFollow(st.ctx, String(b.room ?? ""), b.follow !== false);
  return ok();
});
on("GET", "/api/friends", async (st) =>
  json({ friends: await F.listFriends(st.ctx), requests: await F.listFriendRequests(st.ctx), link: await F.myFriendLink(st.ctx), policy: await F.myFriendPolicy(st.ctx) }),
);
on("GET", "/api/friends/search", async (st, req) => json(await F.searchPeople(st.ctx, new URL(req.url).searchParams.get("q") ?? "")));
on("POST", "/api/friends/requests", async (st, req) => json(await F.sendFriendRequest(st.ctx, await body(req))));
on("POST", "/api/friends/requests/:id/accept", async (st, _r, p) => json({ threadId: await F.acceptFriendRequest(st.ctx, p.id) }));
on("POST", "/api/friends/requests/:id/decline", async (st, _r, p) => (await F.declineFriendRequest(st.ctx, p.id), ok()));
on("POST", "/api/friends/requests/:id/cancel", async (st, _r, p) => (await F.cancelFriendRequest(st.ctx, p.id), ok()));
on("DELETE", "/api/friends/:uid", async (st, _r, p) => (await F.unfriend(st.ctx, p.uid), ok()));
on("POST", "/api/friends/link/rotate", async (st) => json(await F.rotateFriendLink(st.ctx)));
on("PUT", "/api/friends/link", async (st, req) => json(await F.setFriendLinkEnabled(st.ctx, (await body<{ enabled: boolean }>(req)).enabled === true)));
// #esport-translate: แปลข้อความ (ตรวจสิทธิ์อ่านห้อง → DO แปล+cache) · ภาษาปลายทาง = ภาษา UI ของผู้อ่าน
// ถอดเสียงเป็นข้อความ (#esport-voice-transcribe-on): กดเอง · สมาชิกห้อง + มีสิทธิ์รับไฟล์ของผู้ส่ง (ผู้เยาว์/คนแปลกหน้า)
on("POST", "/api/rooms/:room/transcribe", async (st, req, p, env) => {
  const uid = await requireActive(st.ctx);
  const a = await requireRoom(st.ctx, decodeURIComponent(p.room));
  const b = await body<{ key?: string; lang?: string; replace?: boolean }>(req);
  const key = String(b.key ?? "");
  const [head, kind, id, author] = key.split("/");
  if (head !== "file" || `${kind}:${id}` !== a.room || !author || key.includes("..")) throw notFound();
  if (!(await Files.mayReceiveFile(st.ctx, uid, author))) throw forbidden("file_hidden");
  // #stt-spoken-lang: lang = เจ้าของเสียงขอถอดใหม่เป็นภาษานี้ (แทนของเดิมให้ทุกคน) + จำเป็นภาษาพูดของเขา
  const redo = b.lang !== undefined;
  if (redo && author !== uid) throw forbidden("not_voice_owner");
  if (redo && !isLocale(b.lang)) throw new AppError("invalid_locale", 422);
  const r = await viaDo(stub(env, a.room).transcribeFile(a.room, uid, key, redo ? { lang: b.lang!, replace: b.replace === true } : undefined));
  if (r.was) await SttStats.countRedo(st.ctx.db, r.was, r.lang ?? null, r.text);
  else if (!r.cached) await SttStats.countTranscribed(st.ctx.db, r.lang ?? null, r.text); // #stt-correct-rate
  if (redo) await SpeechLang.setSpeechLang(st.ctx, b.lang);
  return json({ text: r.text, cached: r.cached, edited: r.edited, lang: r.lang ?? null, raw: r.raw ?? null });
});
// #stt-correct: เจ้าของข้อความเสียงแก้คำถอด (ปุ่มแก้คำเปิดได้เลย) · เก็บคู่ เสียง+คำเดิม+คำแก้ เฉพาะผู้ที่ยินยอมแยก + ผู้ใหญ่ + สวิตช์เปิด
on("POST", "/api/rooms/:room/transcribe/correct", async (st, req, p, env) => {
  const uid = await requireActive(st.ctx);
  const a = await requireRoom(st.ctx, decodeURIComponent(p.room));
  const b = await body<{ key?: string; text?: string }>(req);
  const key = String(b.key ?? "");
  const [head, kind, id, author] = key.split("/");
  if (head !== "file" || `${kind}:${id}` !== a.room || author !== uid || key.includes("..")) throw forbidden("not_voice_owner");
  const r = await viaDo(stub(env, a.room).correctTranscript(a.room, uid, key, String(b.text ?? "")));
  if (r.changed) await SttStats.countCorrection(st.ctx.db, r.lang, r.orig, r.prev, r.text, r.edited); // #stt-correct-rate (นับแม้สวิตช์เก็บคู่ปิด)
  let stored = false;
  // ยินยอมหลังแก้ → ส่งคำเดิมซ้ำได้ (changed = false แต่ยังเป็นคำแก้) → เก็บคู่ตอนนั้น
  if (r.edited)
    stored = (
      await SttPairs.storePair(st.ctx, uid, { srcKey: key, lang: r.lang, orig: r.orig, fixed: r.text, durMs: r.durMs, audio: () => viaDo(stub(env, a.room).voiceAudio(a.room, uid, key)) })
    ).stored;
  return json({ text: r.text, edited: r.edited, stored, ask_consent: r.edited && !stored && (await SttPairs.shouldAsk(st.ctx, uid)) });
});
on("GET", "/api/stt-pairs/consent", async (st) => json(await SttPairs.myPairStatus(st.ctx)));
// สาธารณะ (ไม่ต้องล็อกอิน · ไม่มีข้อมูลผู้ใช้): smoke หลัง deploy ตรวจว่าสวิตช์เก็บคู่ + หน้า voice-lab ปิดบน prod
on("GET", "/api/stt-pairs/enabled", async (st) => json({ enabled: SttPairs.pairsEnabled(st.ctx) }));
on("PUT", "/api/stt-pairs/consent", async (st, req) => json(await SttPairs.setPairConsent(st.ctx, await body(req))));
on("GET", "/api/admin/stt-pairs", async (st, req) => json(await SttPairs.listPairs(st.ctx, new URL(req.url).searchParams.get("review"))));
on("GET", "/api/admin/stt-pairs/export", async (st, req) => json(await SttPairs.exportApproved(st.ctx, new URL(req.url).searchParams.get("lang"))));
on("GET", "/api/admin/stt-pairs/:id/audio", async (st, _req, p) => SttPairs.readPairAudio(st.ctx, p.id));
on("POST", "/api/admin/stt-pairs/:id/review", async (st, req, p) => json(await SttPairs.reviewPair(st.ctx, p.id, String((await body<{ verdict?: string }>(req)).verdict ?? ""))));
// #lao-record-verify: หน้าอัดเสียงลาว (ลิงก์เชิญ · ผู้ใหญ่ที่ยินยอม · สวิตช์เดียวกับเก็บคู่)
on("GET", "/api/voice-lab/:token", async (st, _req, p) => json(await SttLab.labStatus(st.ctx, p.token)));
on("POST", "/api/voice-lab/:token/take", async (st, req, p) => {
  const q = new URL(req.url).searchParams;
  if (Number(req.headers.get("Content-Length") ?? "0") > 10 * 1024 * 1024) throw new AppError("file_too_large", 413);
  return json(await SttLab.labTake(st.ctx, p.token, { scriptId: q.get("script") ?? "", durMs: Number(q.get("dur")), mime: req.headers.get("Content-Type") ?? "", audio: await req.arrayBuffer() }));
});
on("POST", "/api/voice-lab/:token/confirm", async (st, req, p) => json(await SttLab.labConfirm(st.ctx, p.token, await body(req))));
on("DELETE", "/api/voice-lab/:token/draft/:id", async (st, _req, p) => json(await SttLab.labDiscard(st.ctx, p.token, p.id)));
on("GET", "/api/admin/voice-lab/invites", async (st) => json(await SttLab.listInvites(st.ctx)));
on("POST", "/api/admin/voice-lab/invites", async (st, req) => json(await SttLab.createInvite(st.ctx, await body(req))));
on("DELETE", "/api/admin/voice-lab/invites/:id", async (st, _req, p) => json(await SttLab.revokeInvite(st.ctx, p.id)));
on("GET", "/api/admin/stt-rate", async (st) => json(await SttStats.sttRate(st.ctx)));
on("POST", "/api/admin/stt-alerts/eval", async (st, req) => {
  const b = await body<{ week?: string; lang?: string }>(req);
  return json(await SttAlert.evalFreeModels(st.ctx, String(b.week ?? ""), String(b.lang ?? "")));
});
on("DELETE", "/api/admin/stt-pairs/:id", async (st, _req, p) => json(await SttPairs.deletePair(st.ctx, p.id)));
on("POST", "/api/rooms/:room/translate", async (st, req, p, env) => {
  const uid = requireUser(st.ctx);
  const room = decodeURIComponent(p.room);
  const a = await roomAccess(st.ctx.db, uid, room);
  if (!a) throw forbidden("room_forbidden");
  const b = await body<{ message_id: string; target: string; auto?: boolean }>(req);
  try {
    return json(await stub(env, a.room).translateMessage(a.room, uid, String(b.message_id ?? ""), String(b.target ?? "en"), !!b.auto));
  } catch (e) {
    // โควตาหมด/หยุดอัตโนมัติ/ยาวเกิน = แจ้งสุภาพ (ไม่ใช่ error 500)
    const code = e instanceof Error ? e.message : "translate_failed";
    return json({ error: code }, ["translate_quota", "auto_paused", "translate_user_limit"].includes(code) ? 429 : 400);
  }
});
// #esport-discordlike PR-A: แจ้งเตือน push
on("GET", "/api/push", async (st) => json(await Push.pushStatus(st.ctx)));
// #notify-contract-v2 ข้อ 2: คีย์สาธารณะ VAPID (ค่าสาธารณะ · ไม่ต้องล็อกอิน) ให้ SW ของแอปสมัครก่อนล็อกอินแชท
on("GET", "/api/push/key", async (_st, _req, _p, env) => {
  const keys = Push.pushKeys(env);
  if (!keys) throw notFound();
  return new Response(JSON.stringify({ publicKey: keys.publicKey }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
});
// #notify-contract-v2 ข้อ 6: push ทดสอบ 1 อันไปเครื่องนี้ (ล็อกอิน + CSRF ตาม mutation ทั่วไป)
on("POST", "/api/push/test", async (st, req) => json(await Push.sendTestPush(st.ctx, String((await body<{ endpoint: string }>(req)).endpoint ?? ""))));
on("POST", "/api/push/subscriptions", async (st, req, _p, env) =>
  json(await Push.subscribe(st.ctx, await body<{ endpoint: string; keys: { p256dh: string; auth: string } }>(req), Push.pushOrigin(env, req.headers.get("Origin"), allowedOrigin(env, req)))),
);
on("DELETE", "/api/push/subscriptions", async (st, req) => json(await Push.unsubscribe(st.ctx, String((await body<{ endpoint: string }>(req)).endpoint ?? ""))));
// #call-push-fcm: token FCM ของแอป Android (Capacitor · com.aaiixz.arena) · ล็อกอิน + CSRF ตาม mutation ทั่วไป · ≤ 10 เครื่อง/ผู้ใช้
on("POST", "/api/push/fcm", async (st, req) => json(await Push.registerFcm(st.ctx, await body<{ token?: unknown; app?: unknown; ver?: unknown; project?: unknown }>(req))));
on("DELETE", "/api/push/fcm", async (st, req) => json(await Push.unregisterFcm(st.ctx, (await body<{ token?: unknown }>(req)).token)));
// #call-push-fcm: ทดสอบสายเข้า (โทรหาตัวเองใน 10 วิ · ≤ 3 ครั้ง/10 นาที) · GET = ผลว่าส่งถึงกี่เครื่อง · answer = เปิดหน้าผล (หยุดดังทุกเครื่อง)
// #fcm-project-endpoint: project_id ที่เซิร์ฟเวอร์ใช้ส่ง FCM เทียบ hashbx-apps · ล็อกอินอยู่ = validate_only ไป token ของตัวเอง · ≤ 6/นาที/IP · CORS shell
on("GET", "/api/push/fcm-project", async (st) => {
  if (!FcmHealth.fcmProjectRateOk(st.ctx.ip)) throw new AppError("rate_limited", 429);
  return json(await FcmHealth.fcmProject(st.ctx));
});
on("POST", "/api/push/test-call", async (st) => json(await TestCall.startTestCall(st.ctx)));
on("GET", "/api/push/test-call", async (st, req) => {
  const r = await TestCall.testCallStatus(st.ctx, new URL(req.url).searchParams.get("id"));
  if (!r) throw notFound();
  return json(r);
});
// #call-push-fcm เพิ่ม 2: แอปรายงานผลทดสอบ (รุ่น/Android/สิทธิ์/เวลาถึงเครื่อง/ดังไหม) · ส่งซ้ำ = อัปเดต
on("POST", "/api/push/test-call/result", async (st, req) => json(await TestCallResults.saveTestCallResult(st.ctx, await body<Record<string, unknown>>(req))));
on("POST", "/api/push/test-call/answer", async (st, req) => json(await TestCall.endTestCall(st.ctx, String((await body<{ id?: string }>(req)).id ?? ""), "answered")));
on("PUT", "/api/push/prefs", async (st, req) => json(await Push.setPrefs(st.ctx, await body<{ hide_content?: boolean; calls?: boolean; msgs?: boolean }>(req))));
// ───────── แชทแอดมิน AI (#esport-ai-admin) ─────────
on("GET", "/api/support", async (st) => json(await Support.mySupport(st.ctx)));
on("POST", "/api/support/notice", async (st) => json(await Support.ackNotice(st.ctx)));
on("POST", "/api/support/read", async (st) => json(await Support.markSupportRead(st.ctx)));
on("POST", "/api/support/human", async (st, req) => json(await Support.requestHuman(st.ctx, (await body<{ lang?: string }>(req)).lang)));
on("PUT", "/api/support/messages/:id/rating", async (st, req, p) => json(await Support.rateMessage(st.ctx, p.id, Number((await body<{ rating: number }>(req)).rating))));
/** ถาม: ตอบเป็น SSE (ข้อความไหลทีละชิ้น) · error ก่อนเริ่ม = event error */
on("POST", "/api/support/ask", async (st, req) => {
  const input = await body<{ text?: string; lang?: string; media?: string | null; voice?: boolean; spoken?: boolean }>(req);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const w = writable.getWriter();
  const enc = new TextEncoder();
  // ผู้ใช้พูดแทรก/ปิดการเชื่อมต่อ = ตัดสตรีม Claude ทันที (#kool-voice-short F) · เขียนไม่ได้ = ปลายทางหายไปแล้ว
  const stop = new AbortController();
  req.signal?.addEventListener("abort", () => stop.abort());
  const emit = (e: Support.AskEvent) => void w.write(enc.encode(`data: ${JSON.stringify(e)}\n\n`)).catch(() => stop.abort());
  const run = Support.askSupport(st.ctx, input, emit, stop.signal)
    .catch((e: unknown) => emit({ t: "error", code: e instanceof AppError ? e.code : "server_error" }))
    .finally(() => void w.close().catch(() => {}));
  void run;
  return new Response(readable, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
});
// แนบรูป/ไฟล์ + วิดีโอคอลกับผู้ช่วย (#esport-ai-media): อัปโหลดก่อน (ตรวจชนิด/ขนาด/ต่อวัน) แล้วส่ง media id ไปกับ /api/support/ask
on("GET", "/api/support/media", async (st) => json(await SupportMedia.mediaStatus(st.ctx)));
on("POST", "/api/support/media/notice", async (st) => json(await SupportMedia.ackMediaNotice(st.ctx)));
on("POST", "/api/support/media", async (st, req) => {
  const q = new URL(req.url).searchParams;
  const max = q.get("kind") === "pdf" ? SupportMedia.PDF_MAX_BYTES : SupportMedia.IMAGE_MAX_BYTES;
  if (Number(req.headers.get("Content-Length") ?? "0") > max) throw new AppError("file_too_large", 413);
  return json(await SupportMedia.uploadSupportMedia(st.ctx, q.get("kind") ?? "", q.get("name") ?? "file", await req.arrayBuffer()), 201);
});
on("POST", "/api/support/call/start", async (st) => json(await SupportMedia.callStart(st.ctx)));
on("POST", "/api/support/call/tick", async (st, req) => json(await SupportMedia.callTick(st.ctx, Number((await body<{ sec: number }>(req)).sec))));
// รูป/ภาพกล้องที่ส่งให้ผู้ช่วย = URL สุ่ม + cache สาธารณะ (แบบรูปแนบ /m/ → CSAM Scanning Tool สแกนได้ · Anthropic ดึงผ่านทางนี้)
on("GET", "/m/s/:file", async (_st, req, p, env) => {
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const hit = cache ? await cache.match(req).catch(() => undefined) : undefined;
  if (hit) return hit;
  const m = await SupportMedia.mediaByToken(env.DB, p.file);
  if (!m || !m.data.length) throw notFound();
  const res = new Response(m.data.slice().buffer as ArrayBuffer, {
    headers: { "Content-Type": m.mime, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "X-Robots-Tag": "noindex" },
  });
  if (cache) await cache.put(req, res.clone()).catch(() => {});
  return res;
});
// ผู้ช่วย AI (#esport-ai-assistant): ชื่อ · ความจำ (เจ้าของเท่านั้น)
on("GET", "/api/assistant", async (st) => json(await Assistant.myAssistant(st.ctx)));
on("PUT", "/api/assistant/voice-caption", async (st, req) => json(await Assistant.setVoiceCaption(st.ctx, (await body<{ on: boolean }>(req)).on)));
on("PUT", "/api/assistant/voice-input", async (st, req) => json(await Assistant.setVoiceInput(st.ctx, (await body<{ mode: string }>(req)).mode)));
on("PUT", "/api/assistant/voice-speak", async (st, req) => json(await Assistant.setSpeakMode(st.ctx, (await body<{ mode: string }>(req)).mode)));
on("PUT", "/api/assistant/name", async (st, req) => json(await Assistant.setAssistantName(st.ctx, (await body<{ name: string | null }>(req)).name)));
on("PUT", "/api/assistant/memory", async (st, req) => {
  const b = await body<{ on: boolean; consent?: boolean }>(req);
  return json(await Assistant.setMemory(st.ctx, !!b.on, !!b.consent));
});
on("DELETE", "/api/assistant/memory", async (st) => json(await Assistant.clearMemory(st.ctx)));
on("DELETE", "/api/assistant/memory/:id", async (st, _req, p) => json(await Assistant.deleteMemory(st.ctx, p.id)));
// คุยด้วยเสียง (#esport-ai-voice): ถอดเสียง (ไม่เก็บไฟล์) · เสียงตอบ Workers AI (en/zh/ko) หรือ 204 = เบราว์เซอร์พูดเอง
on("GET", "/api/support/voice", async (st, req) => json(await SupportVoice.voiceStatus(st.ctx, new URL(req.url).searchParams.get("lang") ?? "th")));
on("POST", "/api/support/voice/transcribe", async (st, req) => {
  const q = new URL(req.url).searchParams;
  return json(await SupportVoice.transcribeSupport(st.ctx, await req.arrayBuffer(), Number(q.get("dur") ?? 0), q.get("lang")));
});
on("POST", "/api/support/voice/tts", async (st, req) => {
  const r = await SupportVoice.ttsSupport(st.ctx, await body(req));
  if (!r) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return new Response(new Blob([r.audio.slice().buffer as ArrayBuffer]), { headers: { "Content-Type": r.type, "Cache-Control": "no-store" } });
});
on("GET", "/api/admin/support", async (st) => json(await Support.adminSupportOverview(st.ctx)));
on("GET", "/api/admin/support/threads/:id", async (st, _req, p) => json(await Support.adminThread(st.ctx, p.id)));
on("POST", "/api/admin/support/threads/:id/reply", async (st, req, p) => json(await Support.adminReply(st.ctx, p.id, (await body<{ text: string }>(req)).text)));
on("PUT", "/api/admin/support/threads/:id/status", async (st, req, p) => json(await Support.adminSetStatus(st.ctx, p.id, (await body<{ status: string }>(req)).status)));
on("POST", "/api/admin/support/kb", async (st, req) => json(await Support.adminSaveKb(st.ctx, await body(req))));
on("DELETE", "/api/admin/support/downvotes/:id", async (st, _req, p) => json(await Support.adminDismissDownvote(st.ctx, p.id)));
on("DELETE", "/api/admin/support/kb/:id", async (st, _req, p) => json(await Support.adminDeleteKb(st.ctx, p.id)));
on("PUT", "/api/admin/support/persona", async (st, req) => json(await Support.adminSetPersona(st.ctx, await body(req))));

on("GET", "/api/push/mutes/:room", async (st, _req, p) => json({ muted: await Push.isMuted(st.ctx, decodeURIComponent(p.room)) }));
on("PUT", "/api/push/mutes/:room", async (st, req, p) => {
  const b = await body<{ minutes?: number | null; muted: boolean }>(req);
  return json(await Push.setMute(st.ctx, decodeURIComponent(p.room), b.muted ? (b.minutes ?? null) : false));
});
// #esport-profile: ตั้งค่าโปรไฟล์ + ความเป็นส่วนตัว
on("GET", "/api/me/profile", async (st) => json(await PS.myProfileSettings(st.ctx)));
on("PATCH", "/api/me/profile", async (st, req) => json(await PS.updateProfileDetails(st.ctx, await body<PS.ProfileDetails>(req))));
on("PUT", "/api/me/username", async (st, req) => json(await PS.changeUsername(st.ctx, String((await body<{ username: string }>(req)).username ?? ""))));
on("PUT", "/api/me/avatar-mode", async (st, req) => json(await PS.setAvatarMode(st.ctx, String((await body<{ mode: string }>(req)).mode ?? ""))));
on("POST", "/api/me/avatar", async (st, req) => json(await PS.uploadAvatar(st.ctx, await req.arrayBuffer())));
on("DELETE", "/api/me/avatar", async (st) => json(await PS.deleteAvatar(st.ctx)));
on("PUT", "/api/me/privacy", async (st, req) => json(await PS.setPrivacy(st.ctx, await body<PS.PrivacyPatch>(req))));
on("GET", "/api/profiles/:id", async (st, req, p) => json(await PS.profileView(st.ctx, p.id, { asStranger: new URL(req.url).searchParams.get("as") === "public" })));
// รูปโปรไฟล์ = URL ลับ + cache สาธารณะ (แบบรูปแนบ /m/ → Cloudflare CSAM Scanning Tool สแกนได้)
on("GET", "/m/a/:token", async (_st, req, p, env) => {
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  // cache key รุ่นใหม่ (#chat-avatar-blank: ของเก่าที่ cache ไว้คือไบต์เสีย) · ไม่ขึ้นกับ query ที่ผู้ขอใส่มา
  const key = new Request(`${new URL(req.url).origin}${new URL(req.url).pathname}?cv=${PS.AVATAR_URL_VERSION}`);
  const hit = cache ? await cache.match(key).catch(() => undefined) : undefined;
  if (hit) return hit;
  const a = await PS.avatarByToken(env.DB, p.token);
  if (!a) throw notFound();
  const res = new Response(a.data, {
    headers: { "Content-Type": a.mime, "Cache-Control": "public, max-age=86400, immutable", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "X-Robots-Tag": "noindex" },
  });
  if (cache) await cache.put(key, res.clone()).catch(() => {});
  return res;
});
on("PUT", "/api/me/friend-policy", async (st, req) => (await F.setFriendPolicy(st.ctx, String((await body<{ policy: string }>(req)).policy ?? "")), ok()));

// ───────── DM / บล็อก ─────────
on("GET", "/api/dms", async (st) => json(await listMyDms(st.ctx)));
on("POST", "/api/dms", async (st, req) => json({ id: await startDm(st.ctx, (await body<{ user_id: string }>(req)).user_id) }));
on("POST", "/api/dms/group", async (st, req) => {
  const b = await body<{ user_ids: string[]; name?: string }>(req);
  return json({ id: await createGroupDm(st.ctx, b.user_ids ?? [], b.name) }, 201);
});
on("PATCH", "/api/dms/:id", async (st, req, p) => (await renameGroupDm(st.ctx, p.id, (await body<{ name: string | null }>(req)).name), ok()));
on("GET", "/api/dms/:id/members", async (st, _r, p) => json(await groupMembers(st.ctx, p.id)));
on("POST", "/api/dms/:id/members", async (st, req, p) => json({ added: await addGroupMembers(st.ctx, p.id, (await body<{ user_ids: string[] }>(req)).user_ids ?? []) }));
on("DELETE", "/api/dms/:id/members/:uid", async (st, _r, p) => (await removeGroupMember(st.ctx, p.id, p.uid), ok()));
on("POST", "/api/dms/:id/leave", async (st, _r, p) => (await leaveGroupDm(st.ctx, p.id), ok()));
on("GET", "/api/blocks", async (st) => json(await listMyBlocks(st.ctx)));
on("PUT", "/api/blocks/:uid", async (st, _r, p) => (await blockUser(st.ctx, p.uid), ok()));
on("DELETE", "/api/blocks/:uid", async (st, _r, p) => (await unblockUser(st.ctx, p.uid), ok()));

// ───────── ห้อง / ข้อความ ─────────
on("GET", "/api/unread", async (st) => json(await unreadRooms(st.ctx)));
on("POST", "/api/rooms/:room/read", async (st, _r, p) => (await markRead(st.ctx, p.room), ok()));
on("GET", "/api/rooms/:room/messages", async (st, req, p, env) => {
  const a = await requireRoom(st.ctx, p.room);
  const sp = new URL(req.url).searchParams;
  const before = Number(sp.get("before")) || null;
  return json(await viaDo(stub(env, a.room).historyFor(a.room, st.ctx.userId!, before, sp.get("cl") === "1")));
});
on("POST", "/api/rooms/:room/messages", async (st, req, p, env) => {
  const a = await requireRoom(st.ctx, p.room);
  await requireActive(st.ctx);
  return json(await viaDo(stub(env, a.room).sendMessage(a.room, st.ctx.userId!, await body(req))), 201);
});

// #msg-react: ใครกดอีโมจิอะไร (กด/เอาออกผ่าน WebSocket ของห้อง)
on("GET", "/api/rooms/:room/messages/:id/reactions", async (st, _req, p) => json({ people: await viaDo(whoReacted(st.ctx, p.room, p.id)) }));

// #msg-pin-star: ติดดาว (เห็นคนเดียว) · รายการรวมทุกห้อง (ปักหมุดผ่าน WebSocket ของห้อง)
on("PUT", "/api/rooms/:room/messages/:id/star", async (st, req, p) => json(await setStar(st.ctx, p.room, p.id, (await body<{ starred?: unknown }>(req)).starred === true)));
on("GET", "/api/stars", async (st, req) => json(await listStars(st.ctx, Number(new URL(req.url).searchParams.get("before")) || null)));

// #chat-search: POST เพื่อไม่ให้คำค้นอยู่ใน URL (log)
on("POST", "/api/rooms/:room/search", async (st, req, p) => json(await viaDo(searchRoom(st.ctx, p.room, await body(req)))));

// #room-media: รูป ไฟล์ ลิงก์ ในห้อง
on("GET", "/api/rooms/:room/shared", async (st, req, p) => {
  const q = new URL(req.url).searchParams;
  return json(await viaDo(roomMedia(st.ctx, p.room, q.get("kind"), Number(q.get("before")) || null)));
});

// #msg-forward: ส่งต่อข้อความ (อ่านต้นทางจาก DO เอง · คัดลอกไฟล์ฝั่ง server) · ผลแยกต่อห้อง
on("POST", "/api/forward", async (st, req) => json(await Forward.forwardMessage(st.ctx, await body(req))));
// #contact-card: รายชื่อที่ส่งได้ · ส่งคอนแทค · ข้อมูลการ์ด (ดึงสดจากห้อง + id ข้อความ) · เพิ่มเพื่อนจากการ์ด
on("GET", "/api/contacts/shareable", async (st) => json({ contacts: await Contacts.shareableContacts(st.ctx) }));
on("POST", "/api/contacts/share", async (st, req) => json(await Contacts.shareContact(st.ctx, await body(req))));
on("POST", "/api/rooms/:room/video", async (st, req, p) => json(await Video.offerVideo(st.ctx, p.room, await body(req)), 201));
on("GET", "/api/rooms/:room/video/:id/ice", async (st, _req, p) => json(await Video.videoIce(st.ctx, p.room, p.id)));
on("GET", "/api/rooms/:room/messages/:id/contact", async (st, _req, p) => json(await Contacts.contactCard(st.ctx, p.room, p.id)));
on("POST", "/api/rooms/:room/messages/:id/contact/add", async (st, _req, p) => json(await Contacts.addFromContact(st.ctx, p.room, p.id)));

// ───────── สติกเกอร์ / รายงาน / คิวรีวิว ─────────
on("GET", "/api/stickers", async (st, req) => json(await listStickerPacks(st.ctx, new URL(req.url).searchParams.get("lang") ?? langCookieValue(req))));
// #chat-composer-plus: นับปุ่มที่ใช้บ่อย (ต่อบัญชี) · แผนที่เล็กของการ์ดตำแหน่ง (tile OSM ผ่านเรา · ล็อกอินเท่านั้น ไม่เป็น proxy เปิด)
on("POST", "/api/composer/usage", async (st, req) => {
  const b = await body<{ action: string }>(req);
  await Composer.recordComposerUse(st.ctx, String(b.action ?? ""));
  return ok();
});
on("GET", "/api/map/tile/:z/:x/:y", async (st, _req, p) => {
  await requireActive(st.ctx);
  return MapTiles.fetchTile(MapTiles.tilePath(p.z, p.x, p.y));
});
// #live-location: เริ่ม/หยุด/ถึงแล้ว (จุดใหม่ส่งทาง WebSocket เดิม)
on("POST", "/api/rooms/:room/live", async (st, req, p) => json(await Live.startLive(st.ctx, decodeURIComponent(p.room), await body(req)), 201));
on("DELETE", "/api/rooms/:room/live/:id", async (st, _req, p) => (await Live.stopLive(st.ctx, decodeURIComponent(p.room), p.id), ok()));
on("POST", "/api/rooms/:room/live/:id/arrive", async (st, _req, p) => json(await Live.arriveLive(st.ctx, decodeURIComponent(p.room), p.id)));
// #link-preview-yt: ชื่อ/ช่อง/ภาพปกคลิป YouTube ผ่านเรา (ล็อกอิน + อยู่ในห้องนั้น · รับแค่รหัสคลิป)
on("GET", "/api/rooms/:room/yt/:id", async (st, _req, p) => json(await LinkPreview.clipInfo(await LinkPreview.checkClip(st.ctx, decodeURIComponent(p.room), p.id))));
on("GET", "/api/rooms/:room/yt/:id/cover", async (st, _req, p) => LinkPreview.clipCover(await LinkPreview.checkClip(st.ctx, decodeURIComponent(p.room), p.id)));
// #timeline (issue #213 T1): TIMELINE_ENABLED ไม่ใช่ "1" = 404 ทุกทาง
on("GET", "/api/posts", async (st, req) => {
  const q = new URL(req.url).searchParams;
  return json(await Posts.listPosts(st.ctx, { before: q.get("before"), mine: q.get("mine") === "1" }));
});
on("POST", "/api/posts", async (st, req) => json(await Posts.createPost(st.ctx, await body(req)), 201));
on("DELETE", "/api/posts/:id", async (st, _r, p) => (await Posts.deletePost(st.ctx, p.id), ok()));
on("POST", "/api/admin/posts/:id/hide", async (st, _r, p) => (await Posts.adminHidePost(st.ctx, p.id), ok()));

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
  if (!ATTACHMENT_MIME[type]) throw new AppError("unsupported_type", 415);
  // ไม่มี R2 → เก็บใน Durable Object ของห้อง (≤ 1 MB) ให้ทดสอบได้ก่อน Kelvin ตัดสินเรื่อง R2
  const max = env.MEDIA ? MAX_UPLOAD_BYTES : MAX_FALLBACK_BYTES;
  const len = Number(req.headers.get("Content-Length") ?? "0");
  if (len > max) throw new AppError("file_too_large", 413);
  const raw = await req.arrayBuffer();
  if (raw.byteLength === 0 || raw.byteLength > max) throw new AppError("file_too_large", 413);
  // #photo-multi: ตัด EXIF/พิกัดที่ server ทุกครั้ง (ไม่เชื่อว่าเครื่องตัดมาแล้ว) · ชนิด = ตามเนื้อไฟล์จริง
  const clean = stripImage(new Uint8Array(raw));
  if (!clean) throw new AppError("unsupported_type", 415);
  const buf = clean.data.slice().buffer;
  const key = `att/${a.kind}/${a.id}/${uid}/${crypto.randomUUID()}.${ATTACHMENT_MIME[clean.type]}`;
  if (env.MEDIA) {
    await env.MEDIA.put(key, buf, { httpMetadata: { contentType: clean.type } });
    await viaDo(stub(env, a.room).trackUpload(a.room, key));
  } else {
    // รูปใน DO นับรวมพื้นที่ไฟล์ด้วย (#arena-wa-mode ข้อ 3) · เต็ม = ปฏิเสธ ไม่มีทางเกินฟรี
    if (!(await Files.storageHasRoom(st.ctx, buf.byteLength))) throw new AppError("storage_full", 507);
    await viaDo(stub(env, a.room).putBlob(a.room, key, clean.type, buf));
    await Files.countStorage(st.ctx, buf.byteLength);
  }
  // URL สุ่ม (UUID v4 = 122 บิต) สำหรับโหมด cache ได้ (CSAM Scanning Tool) — เก็บไว้ทุกครั้งเพื่อสลับโหมดได้ทันที
  const token = key.split("/").pop()!.split(".")[0];
  await registerMediaToken(st.ctx, token, key, a.room, uid);
  return json({ key, url: withBase(`/api/media/${key}`), storage: env.MEDIA ? "r2" : "fallback" }, 201);
});
// #photo-multi: ยกเลิก/เอารูปออกก่อนส่ง → ลบรูปที่อัปโหลดไว้ (ของตัวเอง + ยังไม่ถูกส่งเท่านั้น)
on("POST", "/api/upload/discard", async (st, req, _p, env) => {
  const uid = await requireActive(st.ctx);
  const b = await body<{ room?: unknown; keys?: unknown }>(req);
  const a = await requireRoom(st.ctx, String(b.room ?? ""));
  const keys = (Array.isArray(b.keys) ? b.keys : []).filter((k): k is string => typeof k === "string").slice(0, 20);
  return json({ dropped: await viaDo(stub(env, a.room).dropUploads(a.room, uid, keys)) });
});
// #esport-files: แนบไฟล์ทั่วไป — body = เนื้อไฟล์ · ?room=&name= · ตรวจชนิดจริง/ขนาด/ต่อวัน/ห้องปิดไฟล์ (ไม่ผูกอายุบัญชี · #no-24h-limit)
on("POST", "/api/files", async (st, req, _p, env) => {
  const uid = await requireActive(st.ctx);
  const q = new URL(req.url).searchParams;
  const a = await requireRoom(st.ctx, q.get("room") ?? "");
  if (!a.canPost) throw forbidden("blocked");
  // ข้อความเสียง (#esport-voice-msg) = ส่งได้ทุกห้องที่พิมพ์ได้ (ไม่ผูกกับสวิตช์แนบไฟล์ของห้อง) · กฎอื่นเหมือนไฟล์ทุกข้อ
  const voice = q.get("voice") === "1";
  if (!voice && !(await Files.filesAllowedIn(st.ctx.db, a.kind, a.id))) throw forbidden("files_disabled");
  const lim = Files.fileLimits(env);
  if (Number(req.headers.get("Content-Length") ?? "0") > lim.maxBytes) throw new AppError("file_too_large", 413);
  const buf = await req.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > lim.maxBytes) throw new AppError("file_too_large", 413);
  let vet: { ext: string; name: string };
  let voiceMeta: { dur: number; wave: string } | undefined;
  if (voice) {
    const ext = detectVoice(new Uint8Array(buf));
    if (!ext) throw new AppError("file_type_not_allowed", 415);
    const dur = Math.round(Number(q.get("dur")));
    if (!Number.isFinite(dur) || dur < 1000 || dur > 302_000) throw new AppError("voice_length_invalid", 422);
    const wave = String(q.get("wave") ?? "");
    if (!/^[A-Za-z0-9_-]{0,96}$/.test(wave)) throw new AppError("invalid_wave", 422);
    vet = { ext, name: `voice.${ext}` };
    voiceMeta = { dur, wave };
  } else vet = await Files.vetFile(st.ctx, q.get("name") ?? "file", new Uint8Array(buf));
  if (!(await Files.storageHasRoom(st.ctx, buf.byteLength))) throw new AppError("storage_full", 507);
  if (!(await Files.reserveDaily(st.ctx, uid, buf.byteLength))) throw new AppError("file_daily_limit", 429);
  const key = `file/${a.kind}/${a.id}/${uid}/${crypto.randomUUID()}.${vet.ext}`;
  const meta = await viaDo(stub(env, a.room).putFile(a.room, key, { author: uid, name: vet.name, ext: vet.ext, ttlMs: lim.ttlMs, voice: voiceMeta }, buf));
  if (voice) await SttStats.countVoice(st.ctx.db, uid); // #stt-correct-rate
  return json(meta, 201);
});
// ดาวน์โหลด: เฉพาะสมาชิกห้อง · ผู้เยาว์รับเฉพาะจากคนรู้จัก · attachment + nosniff + CSP sandbox (ไม่ render ในหน้าเว็บ)
on("GET", "/api/files/:key+", async (st, _req, p, env) => {
  const uid = requireUser(st.ctx);
  const key = decodeURIComponent(p.key);
  const [head, kind, id, author] = key.split("/");
  if (head !== "file" || key.includes("..") || !author) throw notFound();
  const a = await requireRoom(st.ctx, `${kind}:${id}`);
  if (!(await Files.mayReceiveFile(st.ctx, uid, author))) throw forbidden("file_hidden");
  const f = await viaDo(stub(env, a.room).getFile(key));
  if (!f) return json({ error: "file_expired" }, 410);
  const ascii = f.meta.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(f.data, {
    headers: {
      "Content-Type": FILE_TYPES[f.meta.ext as keyof typeof FILE_TYPES] ?? VOICE_TYPES[f.meta.ext as keyof typeof VOICE_TYPES] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.meta.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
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

// ───────── รูปแนบแบบ URL สุ่ม cache ได้ (MEDIA_CAPABILITY_URLS=1) — ไม่ต้องล็อกอิน: รู้ URL = ดูได้ ─────────
// ปกเกม (#esport-lumivara-logo): Worker ดึงแทนเบราว์เซอร์ (IP ผู้ใช้ไม่หลุดไป Twitch/IGDB) + Cache API ฟรี
on("GET", "/m/c/:game", async (_st, req, p, env) => {
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const hit = cache ? await cache.match(req).catch(() => undefined) : undefined;
  if (hit) return hit;
  const src = await Games.coverUrlOf(env.DB, decodeURIComponent(p.game));
  if (!src) throw notFound();
  const up = await fetch(src, { headers: { Accept: "image/webp,image/jpeg,image/png" } });
  const type = up.headers.get("content-type") ?? "";
  if (!up.ok || !/^image\/(jpeg|png|webp)$/.test(type.split(";")[0])) throw notFound();
  const res = new Response(up.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=604800", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } });
  if (cache) await cache.put(req, res.clone()).catch(() => {});
  return res;
});
on("GET", "/m/:file", async (st, req, p, env) => {
  const [token, ext] = p.file.split(".");
  const key = await mediaKeyForToken(st.ctx, token ?? "");
  if (!key || !key.endsWith(`.${ext}`)) throw notFound();
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const hit = cache ? await cache.match(req).catch(() => undefined) : undefined;
  if (hit) return hit;
  const [, kind, id] = key.split("/");
  let body: ArrayBuffer | ReadableStream | null = null;
  let type = "application/octet-stream";
  if (env.MEDIA) {
    const obj = await env.MEDIA.get(key);
    if (obj) [body, type] = [obj.body, obj.httpMetadata?.contentType ?? type];
  }
  if (!body) {
    const blob = await stub(env, `${kind}:${id}`).getBlob(key);
    if (blob) [body, type] = [blob.data, blob.type];
  }
  if (!body) throw notFound();
  const res = new Response(body, {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "X-Robots-Tag": "noindex" },
  });
  if (cache) await cache.put(req, res.clone()).catch(() => {});
  return res;
});

// ───────── ความปลอดภัย (#esport-safety) ─────────
on("GET", "/api/servers/:id/moderation", async (st, _r, p) => json({ bans: await Mod.listBans(st.ctx, p.id), log: await Mod.modLog(st.ctx, p.id) }));
on("PUT", "/api/servers/:id/bans/:uid", async (st, req, p) => (await Mod.banMember(st.ctx, p.id, p.uid, (await body<{ reason?: string }>(req)).reason), ok()));
on("DELETE", "/api/servers/:id/bans/:uid", async (st, _r, p) => (await Mod.unbanMember(st.ctx, p.id, p.uid), ok()));
on("PUT", "/api/servers/:id/timeouts/:uid", async (st, req, p) => {
  const b = await body<{ minutes: number; reason?: string }>(req);
  await Mod.timeoutMember(st.ctx, p.id, p.uid, b.minutes, b.reason);
  return ok();
});
on("PUT", "/api/servers/:id/filter", async (st, req, p) => (await Mod.setProfanityFilter(st.ctx, p.id, !!(await body<{ on: boolean }>(req)).on), ok()));
on("GET", "/api/me/export", async (st) => {
  const data = await exportMyData(st.ctx);
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="aaiixz-arena-my-data.json"', "Cache-Control": "no-store" },
  });
});
on("POST", "/api/me/delete", async (st, req) => {
  await deleteMyAccount(st.ctx, String((await body<{ confirm: string }>(req)).confirm ?? ""));
  // ล้าง Cache Storage ของเครื่องนี้ด้วย (#esport-instant · หน้าเก็บของผู้ใช้) — IndexedDB แอปล้างเอง (ไม่ใช้ "storage" เพราะจะลบการแจ้งเตือน)
  const h = new Headers({ "Content-Type": "application/json", "Clear-Site-Data": '"cache"' });
  for (const c of clearSessionCookies()) h.append("Set-Cookie", c);
  return new Response('{"ok":true}', { headers: h });
});
// #voice-smoke: smoke หลัง deploy ส่งไฟล์เสียงตัวอย่าง (อัดจริงจาก Chrome webm/mp4 · AAC m4a · Ogg Opus) → ตรวจด้วยตัวตรวจเดียวกับข้อความเสียง
// ไม่ต้องล็อกอิน · ไม่เก็บอะไร · ≤ 64 KB · ตอบแค่ชนิดที่รับ (ไม่ผ่าน = 415 → deploy แดง)
on("POST", "/api/health/voice", async (_st, req) => {
  if (Number(req.headers.get("Content-Length") ?? "0") > 65_536) throw new AppError("file_too_large", 413);
  const buf = await req.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > 65_536) throw new AppError("file_too_large", 413);
  const ext = detectVoice(new Uint8Array(buf));
  return json({ ok: !!ext, ext }, ext ? 200 : 415);
});
// #client-error-log (+ รูปแบบเดิม #esport-voice-play-bug): error จากเครื่อง → client_errors (ไม่มีเนื้อหา · เพดาน/ชม. · 30 วัน)
on("POST", "/api/client-errors", async (st, req) => ok({ ok: true, kept: await ClientErrors.recordClientEvent(st.ctx, await body(req), req.headers.get("User-Agent")) }));
on("GET", "/api/admin/client-errors", async (st) => json(await ClientErrors.clientErrorDaily(st.ctx)));
// #report-problem: แจ้งปัญหา (ข้อความ + รูปหน้าจอ ≤ 3 + ข้อมูลเครื่องอัตโนมัติ) · multipart/form-data
on("POST", "/api/report-problem", async (st, req) => {
  if (Number(req.headers.get("Content-Length") ?? "0") > 1_400_000) throw new AppError("file_too_large", 413);
  const f = await req.formData().catch(() => null);
  if (!f) throw invalid("invalid_input");
  const files = f.getAll("images").filter((x): x is File => typeof x !== "string");
  const images = await Promise.all(files.map(async (x) => new Uint8Array(await x.arrayBuffer())));
  const r = await Report.submitReport(st.ctx, { message: String(f.get("message") ?? ""), page: String(f.get("page") ?? ""), app_version: String(f.get("app_version") ?? ""), images }, req.headers.get("User-Agent"));
  // #report-reply: เรื่องเดิมที่ปิดอัตโนมัติแล้วคนเดิมแจ้งซ้ำ (หน้าเดิม ≤ 14 วัน) = เปิดเรื่องเดิมกลับ
  const reopened = await ReportReply.reopenOnRepeat(st.ctx, r.id);
  // #report-dedupe: เข้ากลุ่มเรื่องคล้ายกัน (หน้า + error + คำสำคัญ) — ไม่คืนรหัสกลุ่มให้ผู้ใช้
  await ReportDedupe.assignGroup(st.ctx, r.id, reopened);
  return json({ ...r, reopened }, 201);
});
// #report-reply: แอดมินตอบผู้แจ้ง · ผู้แจ้งกด ใช้ได้แล้ว / ยังไม่ได้ (+ ข้อความ + รูปหน้าจอใหม่ ≤ 3 · multipart)
// #report-dedupe: แอดมินรวม/แยกกลุ่มเอง
on("POST", "/api/admin/reports/:id/merge", async (st, req, p) => json(await ReportDedupe.mergeReports(st.ctx, p.id, ((await body(req)) as { into?: unknown }).into)));
on("POST", "/api/admin/reports/:id/split", async (st, _req, p) => json(await ReportDedupe.splitReport(st.ctx, p.id)));
on("POST", "/api/admin/reports/:id/reply", async (st, req, p) => json(await ReportReply.replyToReport(st.ctx, p.id, await body(req))));
on("POST", "/api/report-problem/:id/confirm", async (st, _req, p) => json(await ReportReply.confirmFixed(st.ctx, p.id)));
on("POST", "/api/report-problem/:id/not-fixed", async (st, req, p) => {
  if (Number(req.headers.get("Content-Length") ?? "0") > 1_400_000) throw new AppError("file_too_large", 413);
  const f = await req.formData().catch(() => null);
  if (!f) throw invalid("invalid_input");
  const files = f.getAll("images").filter((x): x is File => typeof x !== "string");
  const images = await Promise.all(files.map(async (x) => new Uint8Array(await x.arrayBuffer())));
  return json(await ReportReply.reportNotFixed(st.ctx, p.id, { note: String(f.get("note") ?? ""), images }));
});
on("GET", "/api/admin/report-followups/:id/images/:n", async (st, _req, p) => {
  const img = await ReportReply.followupImage(st.ctx, p.id, Number(p.n));
  return new Response(img.body, { headers: { "Content-Type": img.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
});
on("GET", "/api/report-problem/recent-errors", async (st) => json(await Report.recentErrorsOf(st.ctx, requireUser(st.ctx))));
// แอดมินเท่านั้น · ไม่ cache · nosniff · ไม่ฝังในหน้าอื่น
on("GET", "/api/admin/feedback/:id/images/:n", async (st, _req, p) => {
  const img = await Report.reportImage(st.ctx, p.id, Number(p.n));
  return new Response(img.body, { headers: { "Content-Type": img.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
});
on("POST", "/api/feedback", async (st, req) => json({ id: await Safety.submitFeedback(st.ctx, await body(req), req.headers.get("User-Agent")) }, 201));
on("POST", "/api/waitlist", async (st, req) => (await Safety.joinWaitlist(st.ctx, await body(req)), ok()));
on("GET", "/api/admin/safety", async (st) => json(await Safety.safetyLists(st.ctx)));
on("POST", "/api/admin/safety/words", async (st, req) => {
  const b = await body<{ word: string; lang: SafetyLang }>(req);
  await Safety.addWord(st.ctx, String(b.word ?? ""), b.lang);
  return ok();
});
on("DELETE", "/api/admin/safety/words/:word", async (st, _r, p) => (await Safety.removeWord(st.ctx, p.word), ok()));
on("POST", "/api/admin/safety/domains", async (st, req) => {
  const b = await body<{ domain: string; reason?: string }>(req);
  await Safety.addDomain(st.ctx, String(b.domain ?? ""), b.reason);
  return ok();
});
on("DELETE", "/api/admin/safety/domains/:domain", async (st, _r, p) => (await Safety.removeDomain(st.ctx, p.domain), ok()));
on("GET", "/api/admin/beta-codes", async (st) => json(await Safety.listBetaCodes(st.ctx)));
on("POST", "/api/admin/beta-codes", async (st, req) => json({ code: await Safety.createBetaCode(st.ctx, await body(req)) }, 201));
on("GET", "/api/admin/waitlist", async (st) => json(await Safety.waitlistSummary(st.ctx)));
on("GET", "/api/admin/feedback", async (st) => json(await Safety.feedbackQueue(st.ctx)));
on("POST", "/api/admin/reports/:id/state", async (st, req, p) => json(await AdminReports.setReportState(st.ctx, p.id, (await body<{ state: string }>(req)).state)));
on("POST", "/api/admin/feedback/:id/done", async (st, _r, p) => (await Safety.closeFeedback(st.ctx, p.id), ok()));
on("GET", "/api/admin/errors", async (st) => json(await Safety.errorSummary(st.ctx)));
on("GET", "/api/admin/video-events", async (st, req) => json(await Video.exportVideoEvents(st.ctx, new URL(req.url).searchParams.get("room") ?? "")));
on("GET", "/api/admin/traffic", async (st, req) => {
  const q = new URL(req.url).searchParams;
  return json(await exportTraffic(st.ctx, { user_id: q.get("user"), from: Number(q.get("from")) || null, to: Number(q.get("to")) || null }));
});

/** WebSocket ต่อผู้ใช้ (#esport-realtime): Origin + session + บัญชี active → UserHub ของตัวเองเท่านั้น */
async function hubSocket(st: RequestState, req: Request, env: Env): Promise<Response> {
  if (req.headers.get("Upgrade") !== "websocket") return json({ error: "expected_websocket" }, 426);
  if (!sameOrigin(env, req)) return json({ error: "csrf_origin" }, 403);
  if (!st.ctx.userId) return json({ error: "not_authenticated" }, 401);
  if (!(await isActive(st.ctx.db, st.ctx.userId))) return json({ error: "forbidden" }, 403);
  // เปิดแอป = ข้อความที่รออยู่ "ถึงแล้ว" (ติ๊กสองอันสีเทา · #arena-wa-mode ข้อ 2) — ใช้เห็นล่าสุดตัวเดิม ≤ 1 ครั้ง/5 นาที
  await Presence.touchSeen(st.ctx.db, st.ctx.userId, st.ctx.now()).catch(() => {});
  const headers = new Headers({ Upgrade: "websocket", "x-eh-user": st.ctx.userId, "x-eh-away": new URL(req.url).searchParams.get("away") === "1" ? "1" : "0" });
  return hubOf(env, st.ctx.userId).fetch(new Request("https://do/hub", { headers }));
}

/** WebSocket ห้องแชท: ตรวจ Origin + session + สิทธิ์ห้อง แล้วส่งต่อ DO พร้อม header ที่ Worker ตั้งเอง */
async function realtime(st: RequestState, req: Request, room: string, env: Env): Promise<Response> {
  if (req.headers.get("Upgrade") !== "websocket") return json({ error: "expected_websocket" }, 426);
  if (!sameOrigin(env, req)) return json({ error: "csrf_origin" }, 403);
  if (!st.ctx.userId) return json({ error: "not_authenticated" }, 401);
  const a = await roomAccess(st.ctx.db, st.ctx.userId, room).catch(() => null);
  if (!a || !(await isActive(st.ctx.db, st.ctx.userId))) return json({ error: "room_forbidden" }, 403);
  const hidden = await PS.hidesOnline(st.ctx.db, st.ctx.userId);
  await Presence.touchSeen(st.ctx.db, st.ctx.userId, st.ctx.now()).catch(() => {}); // เห็นล่าสุด (≤ 1 ครั้ง/5 นาที · ช่วงย้าย D1 ข้าม)
  const away = new URL(req.url).searchParams.get("away") === "1" ? "1" : "0"; // เปิด socket ตอนหน้าซ่อน (#arena-call-push)
  const headers = new Headers({ Upgrade: "websocket", "x-eh-user": st.ctx.userId, "x-eh-room": a.room, "x-eh-mod": a.canModerate ? "1" : "0", "x-eh-hidden": hidden ? "1" : "0", "x-eh-away": away });
  // #call-ghost-resume: สายที่หน้านี้ถืออยู่ (hold=<callId> · "-" = ไม่มี) + อยู่ในห้องเสียงไหม · ไม่ส่งมา = หน้าเก่า ไม่ตั้ง header
  const q = new URL(req.url).searchParams;
  const hold = q.get("hold");
  if (hold !== null) headers.set("x-eh-hold", /^[\w-]{1,64}$/.test(hold) && hold !== "-" ? hold : "");
  const voice = q.get("v");
  if (voice !== null) headers.set("x-eh-voice", voice === "1" ? "1" : "0");
  if (q.get("cl") === "1") headers.set("x-eh-cl", "1"); // #call-history: หน้ารู้จักการ์ดสายที่คุยจบ
  return stub(env, a.room).fetch(new Request("https://do/ws", { headers }));
}

/** บัญชีรอผู้ปกครองยินยอม/ถูกระงับ ใช้ได้เฉพาะ endpoint เหล่านี้ (หน้ารอยืนยัน) */
const LIMITED_ALLOW = [/^\/api\/auth\//, /^\/api\/consent(\/|$)/, /^\/api\/zones$/, /^\/api\/me$/, /^\/api\/me\/(export|delete)$/, /^\/api\/feedback$/, /^\/api\/waitlist$/];

/** คืน null ถ้าไม่ใช่ /api/* (ให้ Next.js จัดการ) */
export async function handleApi(req: Request, env: Env): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith("/api/") && !path.startsWith("/m/")) return null;
  if (req.method === "OPTIONS") return preflight(env, req);
  // #user-total-api: สาธารณะ · ตอบก่อน loadRequest = ไม่อ่าน cookie/session และไม่แตะ D1 เมื่อมีผลที่เก็บไว้
  if (path === "/api/public/user-total" && req.method === "GET")
    return withSecurity(await userTotal(env).then((v) => json(v, 200, { "Cache-Control": "public, max-age=300" }), errorResponse), env, req, "api");
  return withSecurity(await routeApi(req, env), env, req, "api");
}

async function routeApi(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  try {
    const st = await loadRequest(env, req);
    const rt = url.pathname.match(/^\/api\/rt\/([^/]+)$/);
    if (rt && req.method === "GET") return await realtime(st, req, decodeURIComponent(rt[1]), env);
    if (url.pathname === "/api/hub" && req.method === "GET") return await hubSocket(st, req, env);
    // #error-alert-chat-push: เซิร์ฟเวอร์ต่อเซิร์ฟเวอร์ (ไม่มี cookie/Origin) · Bearer ALERT_PUSH_KEY แทน CSRF
    if (url.pathname === "/api/push/alert" && req.method === "POST") {
      if (!(await Push.alertKeyOk(env, req.headers.get("Authorization")))) return json({ error: "unauthorized" }, 401);
      const input = Push.parseAlert(await req.json().catch(() => null));
      return json(await Push.sendAlert(env, input));
    }
    // #report-auto-close: GitHub Actions หลัง deploy production + smoke ผ่าน · Bearer REPORT_DEPLOY_KEY แทน CSRF
    if (url.pathname === "/api/internal/reports/deployed" && req.method === "POST") {
      if (!(await ReportReply.deployKeyOk(env, req.headers.get("Authorization")))) return json({ error: "unauthorized" }, 401);
      return json(await ReportReply.closeByDeploy(st.ctx, ((await req.json().catch(() => null)) ?? {}) as { text?: unknown; ref?: unknown }));
    }
    // #fcm-secret-smoke: GitHub Actions หลัง deploy (Bearer REPORT_DEPLOY_KEY เดิม) · คืนแค่สถานะ ไม่คืนค่า secret
    if (url.pathname === "/api/internal/fcm/health" && req.method === "GET") {
      if (!(await ReportReply.deployKeyOk(env, req.headers.get("Authorization")))) return json({ error: "unauthorized" }, 401);
      return json(await FcmHealth.checkFcm(env));
    }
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
    const res = errorResponse(e);
    if (res.status >= 500) {
      // สรุป error ฝั่ง server ลง D1 (Workers Logs ฟรีเก็บแค่ 3 วัน) · path แทน id ด้วย :id
      const route = url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ":id").replace(/\/(channel|dm)(%3A|:)[^/]+/g, "/:room").slice(0, 100);
      await recordServerError(env, `${req.method} ${route} ${res.status}`, e instanceof Error ? e.message : String(e));
    }
    return res;
  }
}
