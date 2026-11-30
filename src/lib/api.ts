"use client";
/** fetch ไป /api/* พร้อม x-csrf-token (อ่านจาก cookie __Host-eh_csrf ที่ไม่ใช่ HttpOnly) */
export function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (init.method && init.method !== "GET") headers.set("x-csrf-token", csrfToken());
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "generic");
  return data;
}
