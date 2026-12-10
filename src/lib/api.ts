"use client";
/** fetch ไป /api/* พร้อม x-csrf-token (อ่านจาก cookie __Host-eh_csrf ที่ไม่ใช่ HttpOnly) */
export function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)__Host-eh_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

export async function api<T = unknown>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (init.method && init.method !== "GET") headers.set("x-csrf-token", csrfToken());
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  // #arena-age-jit-ก: ยังไม่มีวันเกิด → แผ่นถามวันเกิด (AgeGate) → บันทึกแล้วลองคำขอเดิมอีกครั้ง
  if (res.status === 403 && data.error === "age_required" && !retried) {
    const w = window as unknown as { __arenaAskAge?: () => Promise<boolean>; __arenaAgeAutoAsked?: boolean };
    // GET ที่ยิงเองระหว่างพิมพ์ (ค้นหา) ถามครั้งเดียวต่อหน้า — กด "ไว้ทีหลัง" แล้วไม่เด้งซ้ำทุกตัวอักษร
    const auto = !init.method || init.method === "GET";
    if (w.__arenaAskAge && !(auto && w.__arenaAgeAutoAsked)) {
      if (auto) w.__arenaAgeAutoAsked = true;
      if (await w.__arenaAskAge()) return api<T>(path, init, true);
    }
  }
  if (!res.ok) throw new Error(data.error ?? "generic");
  return data;
}
