import { env } from "cloudflare:test";
import { makeCtx } from "../src/server/ctx";
import { completeOnboarding, ensureProfile } from "../src/server/services/profiles";

export const ctxOf = (uid: string | null) => makeCtx(env, uid);

let n = 0;
/** สร้างผู้ใช้ทดสอบ (เขียน D1 ตรงได้เฉพาะใน test) */
export async function mkUser(opts: { birth?: string; zone?: string; admin?: boolean; onboard?: boolean; name?: string } = {}) {
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES (?, ?, 1, ?)").bind(id, `${id}@x.test`, now).run();
  await ensureProfile(ctxOf(id), id, opts.name ?? "Player", null);
  if (opts.admin) await env.DB.prepare("INSERT INTO app_admins (user_id, created_at) VALUES (?, ?)").bind(id, now).run();
  if (opts.onboard !== false) {
    await completeOnboarding(ctxOf(id), {
      birth_date: opts.birth ?? "1995-05-05",
      country_zone: opts.zone ?? "th",
      username: `u${(++n).toString(36)}${id.slice(0, 6)}`.replace(/-/g, ""),
    });
  }
  return id;
}

/** วันเกิดที่ทำให้อายุ = years ปี ณ วันนี้ */
export function birthForAge(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
