export function routeOf(file: string): string;
export const SWITCHED_OFF: Record<string, string>;
export const SAMPLE: Record<string, string>;
export const PUBLIC_PAGES: string[];
export function pagesToCheck(files: string[]): string[];
export function hasPage(path: string, routes: string[], statics: string[]): boolean;
export function pathsIn(src: string): string[];
export function hrefsIn(html: string, page: string, hosts: string[]): string[];
export function isRed(status: number): boolean;
export const TITLE: string;
export type Red = { url: string; status: number; from: string };
export function issueBody(red: Red[], at: string): string;
export function syncIssue(gh: (path: string, method?: string, body?: unknown) => Promise<any>, repo: string, red: Red[], at: string): Promise<"opened" | "updated" | "none" | "closed">; // eslint-disable-line @typescript-eslint/no-explicit-any
