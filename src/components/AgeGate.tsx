"use client";
import { useEffect, useRef, useState } from "react";
import { withBase } from "@/lib/base-path";
import { csrfToken } from "@/lib/api";
import { ts } from "@/lib/text-size";

type Labels = { title: string; body: string; label: string; save: string; cancel: string; errors: Record<string, string>; generic: string };

/**
 * #arena-age-jit-ก (Kelvin 8 ธ.ค. 22:4x): แผ่นเล็กในหน้า (ไม่ใช่หน้าแยก) ถามวันเกิดครั้งแรกที่ผู้ใช้ที่ยังไม่มีวันเกิด
 * ค้นหา/ขอเป็นเพื่อนคนแปลกหน้า · เปิด/รับ DM คนแปลกหน้า · ห้อง 18+ — เซิร์ฟเวอร์ตอบ age_required → api() เปิดแผ่นนี้
 * → บันทึกแล้วทำคำขอเดิมซ้ำครั้งเดียว (กฎตามอายุจริง) · ไทย < 20 = ไปหน้ายินยอมผู้ปกครอง
 */
export function AgeGate({ l }: { l: Labels }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const w = window as unknown as { __arenaAskAge?: () => Promise<boolean> };
    w.__arenaAskAge = () =>
      new Promise<boolean>((res) => {
        resolver.current?.(false);
        resolver.current = res;
        setErr(null);
        setOpen(true);
      });
    return () => {
      delete w.__arenaAskAge;
    };
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const close = (ok: boolean) => {
    setOpen(false);
    setBusy(false);
    resolver.current?.(ok);
    resolver.current = null;
  };

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const birth = new FormData(e.currentTarget).get("birth_date");
    const res = await fetch("/chat/api/me/birth-date", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
      body: JSON.stringify({ birth_date: birth }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { error?: string; account_status?: string };
    if (!res?.ok) {
      setBusy(false);
      return setErr(l.errors[data.error ?? ""] ?? l.generic);
    }
    if (data.account_status === "pending_consent") {
      window.location.href = withBase("/consent"); // ไทย < 20: ต้องผู้ปกครองยินยอมก่อน (ตามเดิม)
      return close(false);
    }
    close(true);
  }

  if (!open) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="age-sheet-backdrop" onClick={(e) => e.target === e.currentTarget && close(false)}>
      <form className="age-sheet card stack sheet-panel" role="dialog" aria-modal="true" aria-labelledby="age-sheet-title" onSubmit={save} data-testid="age-sheet">
        <h2 id="age-sheet-title" style={{ margin: 0, fontSize: ts(18) }}>{l.title}</h2>
        <p className="help" style={{ margin: 0 }}>{l.body}</p>
        <label>
          {l.label}
          <input ref={input} type="date" name="birth_date" required max={today} />
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={() => close(false)}>{l.cancel}</button>
          <button className="btn btn-primary" disabled={busy}>{l.save}</button>
        </div>
      </form>
    </div>
  );
}

/** เปิดแผ่นถามวันเกิดเอง (เช่น ปุ่ม "มีห้อง 18+") → true = บันทึกแล้ว */
export function askAge(): Promise<boolean> {
  const w = window as unknown as { __arenaAskAge?: () => Promise<boolean> };
  return w.__arenaAskAge ? w.__arenaAskAge() : Promise.resolve(false);
}
