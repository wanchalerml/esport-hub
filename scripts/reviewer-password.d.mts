/** ชนิดของ scripts/reviewer-password.mjs (ใช้ในเทสต์) */
export const ITER: number;
export function hashPassword(password: string, salt?: Uint8Array, iter?: number): string;
export function randomPassword(n?: number): string;
