"use client";
import { callBusy, getLine } from "@/lib/call-line";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { installCapture } from "./Install";
import { canPreload } from "@/lib/local-store";
import { withBase } from "@/lib/base-path";
import { onShellOrigin } from "@/lib/arena-nav-hide";

// โหลดโมดูล Install ทุกหน้า → เก็บ beforeinstallprompt ได้ตั้งแต่ต้น
void installCapture;

const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const TABS = ["/home", "/friends", "/servers", "/games", "/settings"];

/**
 * Service worker (#esport-instant)
 * - ลงทะเบียนตามเวอร์ชัน build → deploy ใหม่ = SW ใหม่ติดตั้งเงียบ ๆ แล้วแจ้ง "มีเวอร์ชันใหม่" (แอปอยู่เบื้องหลัง = อัปเดตเองเลย)
 * - หน้าที่เปิดจากเครื่อง: SW บอกเมื่อของใหม่ต่างจากที่แสดง → refresh ข้อมูลเงียบ ๆ · session หมด = โหลดใหม่ (ไป login)
 * - ตอนว่าง (Wi-Fi/ไม่ประหยัดดาต้า): ให้ SW เก็บหน้า 5 แท็บไว้ → เปิดครั้งหน้า/ออฟไลน์เห็นทันที
 */
export function RegisterSW({ newVersion, reloadNow }: { newVersion?: string; reloadNow?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    const sw = navigator.serviceWorker;
    const hadController = !!sw.controller;
    // #arena-chat-same-origin: บน origin ของ shell (app.aaiixz.com/chat) ใช้ SW/แจ้งเตือนของ shell ไม่ลงทะเบียนของเรา (scope ชนกัน)
    // arena.aaiixz.com: ไฟล์อยู่ใต้ /chat แต่คง scope "/" = registration เดิม (อัปเดตแทนที่ ไม่เสียการสมัครแจ้งเตือน)
    if (onShellOrigin()) return;
    sw.register(`/chat/sw.js?v=${encodeURIComponent(BUILD)}`, { scope: "/" }).catch(() => {});
    const onChange = () => {
      if (!hadController) return; // ติดตั้งครั้งแรก ไม่ต้องแจ้ง
      if (document.visibilityState === "hidden" && !callBusy()) location.reload(); // กำลังโทร = รอผู้ใช้กดเอง
      else setUpdate(true);
    };
    const onMsg = (e: MessageEvent) => {
      const m = e.data || {};
      if (m.t === "sw-fresh" && m.path === location.pathname) router.refresh();
      if (m.t === "sw-reload") location.reload();
    };
    sw.addEventListener("controllerchange", onChange);
    sw.addEventListener("message", onMsg);
    // #sw-expired-wipe: บอก SW ว่าพร้อมฟังแล้ว → รับข้อความที่ส่งมาก่อนแอปติดตัวฟัง (เช่น session หมด → โหลดใหม่ไป login)
    sw.controller?.postMessage({ t: "hello" });
    return () => {
      sw.removeEventListener("controllerchange", onChange);
      sw.removeEventListener("message", onMsg);
    };
  }, [router]);
  // เตรียมหน้า 5 แท็บไว้ในเครื่องตอนว่าง (SW ข้ามหน้าที่ยังสดภายใน 30 นาที)
  useEffect(() => {
    if (!TABS.includes(path) || process.env.NODE_ENV !== "production") return;
    const warm = () => {
      if (!canPreload()) return;
      navigator.serviceWorker?.controller?.postMessage({ t: "warm", paths: TABS.filter((p) => p !== path).map(withBase) });
    };
    // เลขของ requestIdleCallback กับ setTimeout คนละชุด → ยกเลิกให้ตรงชนิด (เดิมเรียก clearTimeout ด้วยเลข idle = ล้าง timer ของส่วนอื่นที่เลขตรงกัน · #call-stay: หน้าอยู่ยาวขึ้นระหว่างสาย)
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(warm, { timeout: 8000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(warm, 3000);
    return () => clearTimeout(t);
  }, [path]);
  if (!update || !newVersion) return null;
  return (
    <div className="update-toast" role="status">
      <span>{newVersion}</span>
      <button className="btn-sm primary" onClick={() => (callBusy() && !window.confirm(getLine()!.props.u.callUi.leaveAsk) ? undefined : location.reload())}>
        {reloadNow}
      </button>
    </div>
  );
}
