import type { Ctx } from "../ctx";
import { first, run } from "../db";
import { AppError, invalid } from "../errors";
import { b64url, randomToken, sha256 } from "./crypto";
import { safeNext } from "./email";
import { loginWithIdentity } from "./session";

export type Provider = "google" | "discord";
const STATE_TTL_MS = 10 * 60_000;

const CONF = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email profile",
  },
  discord: {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/oauth2/token",
    scope: "identify email",
  },
} as const;

function creds(ctx: Ctx, p: Provider) {
  const id = p === "google" ? ctx.env.GOOGLE_CLIENT_ID : ctx.env.DISCORD_CLIENT_ID;
  const secret = p === "google" ? ctx.env.GOOGLE_CLIENT_SECRET : ctx.env.DISCORD_CLIENT_SECRET;
  if (!id || !secret) throw new AppError("oauth_not_configured", 503);
  return { id, secret };
}

export const redirectUri = (origin: string, p: Provider) => `${origin}/api/auth/callback/${p}`;

/** สร้าง URL ไปหน้าล็อกอินของ provider (state + PKCE เก็บใน D1 ไม่ต้องใช้ secret ลงชื่อ cookie) */
export async function startOAuth(ctx: Ctx, p: Provider, origin: string, next?: string | null): Promise<string> {
  const { id } = creds(ctx, p);
  const state = randomToken();
  const verifier = randomToken(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  await run(
    ctx.db,
    "INSERT INTO oauth_states (state, provider, code_verifier, next_path, expires_at) VALUES (?, ?, ?, ?, ?)",
    await sha256(state),
    p,
    verifier,
    safeNext(next),
    ctx.now() + STATE_TTL_MS,
  );
  const u = new URL(CONF[p].authorize);
  u.search = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(origin, p),
    response_type: "code",
    scope: CONF[p].scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(p === "google" ? { prompt: "select_account" } : {}),
  }).toString();
  return u.toString();
}

export async function finishOAuth(ctx: Ctx, p: Provider, origin: string, code: string, state: string): Promise<{ userId: string; next: string }> {
  const { id, secret } = creds(ctx, p);
  const st = await first<{ code_verifier: string; next_path: string }>(
    ctx.db,
    "DELETE FROM oauth_states WHERE state = ? AND provider = ? AND expires_at > ? RETURNING code_verifier, next_path",
    await sha256(state),
    p,
    ctx.now(),
  );
  if (!st) throw invalid("oauth_state_invalid");
  const tokenRes = await fetch(CONF[p].token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(origin, p),
      code_verifier: st.code_verifier,
    }),
  });
  if (!tokenRes.ok) throw new AppError("oauth_token_failed", 502);
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new AppError("oauth_token_failed", 502);

  if (p === "google") {
    const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
    if (!r.ok) throw new AppError("oauth_profile_failed", 502);
    const u = (await r.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
    const userId = await loginWithIdentity(ctx, {
      provider: "google",
      providerAccountId: u.sub,
      email: u.email ?? null,
      emailVerified: !!u.email_verified,
      name: u.name,
      avatarUrl: u.picture,
    });
    return { userId, next: st.next_path };
  }
  const r = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${access_token}` } });
  if (!r.ok) throw new AppError("oauth_profile_failed", 502);
  const u = (await r.json()) as { id: string; username: string; global_name?: string | null; email?: string | null; verified?: boolean; avatar?: string | null };
  const userId = await loginWithIdentity(ctx, {
    provider: "discord",
    providerAccountId: u.id,
    email: u.email ?? null,
    emailVerified: !!u.verified,
    name: u.global_name ?? u.username,
    avatarUrl: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png` : null,
  });
  return { userId, next: st.next_path };
}

/** ลบ state/token ที่หมดอายุ (เรียกตอนล็อกอิน ไม่ต้องใช้ cron) */
export async function cleanupExpired(ctx: Ctx) {
  const now = ctx.now();
  await ctx.db.batch([
    ctx.db.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now),
    ctx.db.prepare("DELETE FROM email_tokens WHERE expires_at < ?").bind(now - 24 * 3600_000),
    ctx.db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
  ]);
}
