/**
 * ตัวนับคำขอ Worker รายวัน (#esport-p1) — โควตา Workers Free 100k/วัน ใช้ร่วมกับ rrevx
 * - นับใน memory ของ isolate แล้วเขียน D1 แบบรวบ (≤ 1 ครั้ง/นาที/isolate) จึงไม่กินโควตาเขียน D1
 * - วัน = UTC (รอบรีเซ็ตโควตาของ Cloudflare)
 * - ไฟล์ static (/_next/static, /stickers, ไอคอน) ไม่ผ่าน Worker จึงไม่ถูกนับ (และไม่กินโควตา)
 */
import type { Env } from "./env";

export const FREE_DAILY_REQUESTS = 100_000;
const FLUSH_EVERY_MS = 60_000;
const FLUSH_AT = 500;

const state = { day: "", pending: 0, lastFlush: 0 };

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export async function flushUsage(env: Env, worker = "arena", now = Date.now()): Promise<void> {
  if (state.pending === 0) return;
  const n = state.pending;
  const day = state.day;
  state.pending = 0;
  state.lastFlush = now;
  try {
    await env.DB.prepare(
      `INSERT INTO usage_daily (day, worker, requests) VALUES (?, ?, ?)
       ON CONFLICT (day, worker) DO UPDATE SET requests = requests + excluded.requests`,
    )
      .bind(day, worker, n)
      .run();
  } catch {
    state.pending += n; // เขียนไม่สำเร็จ เก็บไว้รอบหน้า
  }
}

/** เรียกทุกคำขอที่เข้า Worker (worker.ts) */
export function countRequest(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, now = Date.now()) {
  const day = utcDay(now);
  if (state.day !== day) {
    if (state.pending > 0) ctx.waitUntil(flushUsage(env, "arena", now));
    state.day = day;
  }
  state.pending++;
  if (state.pending >= FLUSH_AT || now - state.lastFlush >= FLUSH_EVERY_MS) ctx.waitUntil(flushUsage(env, "arena", now));
}

/**
 * ยอดคำขอทั้งบัญชี Cloudflare วันนี้ (รวม Worker ทุกตัว + Pages Functions ของ rrevx) ผ่าน GraphQL Analytics API
 * ต้องมี secret CF_ANALYTICS_TOKEN (สิทธิ์ Account Analytics: Read) + var CF_ACCOUNT_ID · ไม่มี = คืน null
 */
let accountCache: { at: number; data: AccountUsage } | null = null;
export interface AccountUsage {
  day: string;
  workers: { script: string; requests: number }[];
  pagesFunctions: number;
  total: number;
}

export async function accountUsage(env: Env, now = Date.now()): Promise<AccountUsage | { error: string } | null> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return null;
  if (accountCache && now - accountCache.at < 5 * 60_000 && accountCache.data.day === utcDay(now)) return accountCache.data;
  const day = utcDay(now);
  const query = `query ($acc: String!, $day: Date!) {
    viewer { accounts(filter: { accountTag: $acc }) {
      workersInvocationsAdaptive(limit: 100, filter: { date_geq: $day, date_leq: $day }) { sum { requests } dimensions { scriptName } }
      pagesFunctionsInvocationsAdaptiveGroups(limit: 100, filter: { date_geq: $day, date_leq: $day }) { sum { requests } }
    } } }`;
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { acc: env.CF_ACCOUNT_ID, day } }),
    });
    const body = (await res.json()) as {
      data?: { viewer: { accounts: { workersInvocationsAdaptive: { sum: { requests: number }; dimensions: { scriptName: string } }[]; pagesFunctionsInvocationsAdaptiveGroups: { sum: { requests: number } }[] }[] } };
      errors?: { message: string }[];
    };
    const acc = body.data?.viewer.accounts[0];
    if (!res.ok || !acc) return { error: body.errors?.[0]?.message ?? `http_${res.status}` };
    const workers = new Map<string, number>();
    for (const w of acc.workersInvocationsAdaptive) workers.set(w.dimensions.scriptName, (workers.get(w.dimensions.scriptName) ?? 0) + w.sum.requests);
    const pagesFunctions = acc.pagesFunctionsInvocationsAdaptiveGroups.reduce((n, g) => n + g.sum.requests, 0);
    const list = [...workers].map(([script, requests]) => ({ script, requests })).sort((a, b) => b.requests - a.requests);
    const data = { day, workers: list, pagesFunctions, total: list.reduce((n, w) => n + w.requests, 0) + pagesFunctions };
    accountCache = { at: now, data };
    return data;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "fetch_failed" };
  }
}

/** ใช้ใน test */
export function _resetUsageState() {
  state.day = "";
  state.pending = 0;
  state.lastFlush = 0;
  accountCache = null;
}
