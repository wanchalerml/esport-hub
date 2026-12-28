"use client";
import { useEffect, useRef, useState } from "react";
import type { UI } from "@/i18n/ui";
import { api } from "@/lib/api";

/** ผลจาก GET/POST /chat/api/push/test-call (ตรงกับ TestCallStatus ฝั่งเซิร์ฟเวอร์) */
type TestCallStatus = {
  id: string;
  state: "waiting" | "ringing" | "ended";
  ring_at: number;
  end_at: number;
  devices: number;
  sent: number;
  ended: "answered" | "declined" | "timeout" | null;
  answered_at: number | null;
  fcmErrors?: Record<string, number>;
  remaining: number;
};

/**
 * #call-push-fcm: ปุ่ม "ทดสอบสายเข้า (10 วิ)" — โทรหาตัวเอง (ทุกเครื่องของบัญชีนี้ · web push + แอป Android)
 * กดรับจากแจ้งเตือน/แอป → เปิดหน้านี้พร้อม ?testcall=<id> = แสดงผล (ไม่เปิดสาย WebRTC จริง) · หน้า /me ของแอปลิงก์มาที่ #test-call
 */
export function TestCall({ u }: { u: UI }) {
  const t = u.testCall;
  const [st, setSt] = useState<TestCallStatus | null>(null);
  const [answered, setAnswered] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [ready, setReady] = useState(false); // หลัง hydrate = ปุ่มมี handler แล้ว (เทสต์รอสัญญาณนี้ก่อนคลิก)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  const follow = (id: string) => {
    stop();
    timer.current = setInterval(async () => {
      setNow(Date.now());
      try {
        const s = await api<TestCallStatus>(`/chat/api/push/test-call?id=${encodeURIComponent(id)}`);
        setSt(s);
        if (s.state === "ended") stop();
      } catch {
        // ลองรอบหน้า
      }
    }, 1000);
  };

  useEffect(() => {
    setReady(true);
    // กดรับสายทดสอบ → มาที่หน้านี้ ?testcall=<id> → บันทึกว่ารับ (หยุดดังทุกเครื่อง) แล้วแสดงผล
    const id = new URLSearchParams(location.search).get("testcall");
    if (id) {
      setAnswered(true);
      document.getElementById("test-call")?.scrollIntoView({ block: "center" });
      void api<TestCallStatus>("/chat/api/push/test-call/answer", { method: "POST", body: JSON.stringify({ id }) }).then(setSt, () => setAnswered(false));
    }
    return stop;
  }, []);

  const start = async () => {
    setBusy(true);
    setErr(null);
    setAnswered(false);
    try {
      const s = await api<TestCallStatus>("/chat/api/push/test-call", { method: "POST" });
      setSt(s);
      setNow(Date.now());
      follow(s.id);
    } catch (x) {
      const c = x instanceof Error ? x.message : "";
      setErr(c === "no_devices" ? t.none : c === "calls_off" ? t.off : c === "rate_limited" ? t.limit : c === "push_disabled" ? u.pushNotConfigured : u.error);
    } finally {
      setBusy(false);
    }
  };

  const fill = (s: string) => s.replace("{sent}", String(st?.sent ?? 0)).replace("{devices}", String(st?.devices ?? 0));
  let line: string | null = null;
  if (st) {
    if (answered || st.ended === "answered") line = `${t.answered} · ${fill(t.ringing)}`;
    else if (st.state === "waiting") line = t.waiting.replace("{n}", String(Math.max(1, Math.ceil((st.ring_at - now) / 1000))));
    else if (st.state === "ringing") line = fill(t.ringing);
    else if (st.ended === "declined") line = `${t.declined} · ${fill(t.ringing)}`;
    else line = `${t.timeout} · ${fill(t.ringing)}`;
  }

  // #fcm-send-error-visible: ส่งไม่สำเร็จ → แสดงรหัสอย่างเดียว (ไม่มีข้อความดิบจาก Google)
  const errCodes = st && st.state !== "waiting" ? Object.entries(st.fcmErrors ?? {}).map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)) : [];

  return (
    <section className="card stack" id="test-call" data-testid="test-call" data-ready={ready ? "1" : undefined} style={{ marginTop: 12 }}>
      <strong>{answered ? t.result : t.btn}</strong>
      <p className="help" style={{ margin: 0 }}>{t.help}</p>
      <button type="button" className="btn" data-testid="test-call-btn" disabled={busy || st?.state === "waiting" || st?.state === "ringing"} onClick={start}>
        {t.btn}
      </button>
      {line && (
        <p className="help" role="status" data-testid="test-call-status" style={{ margin: 0 }}>
          {line}
        </p>
      )}
      {errCodes.length > 0 && (
        <p className="help" role="alert" data-testid="test-call-send-errors" style={{ margin: 0 }}>
          {t.sendFailed.replace("{codes}", errCodes.join(", "))}
        </p>
      )}
      {err && (
        <p className="help" role="alert" data-testid="test-call-error" style={{ margin: 0 }}>
          {err}
        </p>
      )}
    </section>
  );
}
