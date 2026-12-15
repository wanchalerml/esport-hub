/** ชนิดของ scripts/ai-eval-scoped.mjs (ใช้ในเทสต์) */
type Rep = { results: { id: string; ok: boolean; fails: string[]; micro?: number; ms?: number; skipped?: boolean; failed?: boolean; group?: string; lang?: string }[] } | null;
export type Stat = { n: number; valid: number; pass: number; rate: number; skipped: number; failed: number; ms: number; per1000: number } | null;
export const MONTHLY_CAP_USD: number;
export const RUN_CAP_USD: number;
export function stat(rep: Rep, pick?: (r: NonNullable<Rep>["results"][number]) => boolean): Stat;
export function recommend(h: Stat, s: Stat): { model: string; why: string };
export function sumUsd(dir: string | undefined): { usd: number; files: number };
