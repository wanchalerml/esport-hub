export const HOST: string;
export const WORKER: string;
export const CALLBACK: string;
type Domain = { hostname: string; service?: string };
export function domainVerdict(
  s: { domains: Domain[] | null; changeset: { added?: Domain[]; updated?: Domain[]; removed?: Domain[]; conflicting?: Domain[] } | null; dns: string[] | null },
  host?: string,
  worker?: string,
): { ok: boolean; ours: boolean; why: string };
export function shellReady(status: number, location: string | null): boolean;
