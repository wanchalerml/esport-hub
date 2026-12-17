/** ชนิดของ scripts/d1-read.mjs (ใช้ในเทสต์) */
export const MAX_SQL: number;
export const MAX_ROWS: number;
export const READ_PRAGMAS: Set<string>;
export const META_TABLES: Set<string>;
export function checkSql(input: unknown): { ok: true; sql: string; meta: boolean } | { ok: false; reason: string };
export function isMeta(sql: string): boolean;
export function isAggColumn(name: string): boolean;
export function formatRows(rows: Record<string, unknown>[] | undefined, meta: boolean): string[];
export function resolveD1(env: "production" | "preview", cfFn?: (path: string, init?: RequestInit) => Promise<unknown>): Promise<{ name: string; db: { name: string; uuid: string } | undefined; note: string }>;
export function latestMigrationFile(dir?: URL): string | null;
export function headerLines(a: { name: string; uuid?: string; last: string | null; latest: string | null; env: string }): string[];
export function latestOf(files: Iterable<string>): string | null;
