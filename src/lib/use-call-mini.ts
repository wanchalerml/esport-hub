"use client";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { BASE_PATH } from "./base-path";
import { isWaMode } from "./arena-nav-hide";
import { chatGo } from "./chat-go";

const GAP = 8;
const FULL_H = 128;
/** นิ้วแตะจริงขยับได้ถึงราว 15px แล้วเบราว์เซอร์ยังนับเป็นการแตะ — ต่ำกว่านี้ห้ามถือว่าลาก ไม่งั้นแตะแล้วไม่ขยาย (#call-expand-btn) */
const DRAG_MIN = 15;
/** เหลือที่น้อยกว่านี้ (แป้นพิมพ์เปิดบนจอเล็ก) = ซ่อนภาพไว้ก่อน ไม่บังช่องพิมพ์ (ภาพ/เสียงไม่หยุด · แถบสายยังอยู่) */
const MIN_H = 56;

type Box = { w: number; h: number; maxX: number; maxY: number };

/** ขอบล่างที่ใช้ได้ของหน้าทั่วไป = เหนือเมนูล่าง (ของแชทหรือของ shell) */
function pageEnd(): number {
  const h = window.visualViewport?.height ?? window.innerHeight;
  const bar = document.querySelector<HTMLElement>(".app > .tabbar")?.getBoundingClientRect();
  const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--arena-nav-h")) || 0;
  return Math.min(h - nav, bar?.height && bar.top > h / 2 ? bar.top : h);
}

/**
 * #call-minimize: หน้าต่างภาพเล็กตอนย่อจอโทร — ใช้ <video> ตัวเดิม เปลี่ยนแค่ style (ไม่ถอด element ไม่ตั้ง srcObject ใหม่)
 * อยู่ใต้แถบสาย ลากได้ในช่องข้อความเท่านั้น (ระหว่างแถบสายกับช่องพิมพ์) · แตะ (ไม่ได้ลาก) = onTap
 */
export function useMiniVideo(bar: RefObject<HTMLDivElement | null>, on: boolean, onTap: () => void, place = 0) {
  const [box, setBox] = useState<Box | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = bar.current;
    const chat = el?.closest<HTMLElement>(".chat, .app") ?? (el ? document.body : null); // #call-stay: หน้าอื่น = ถึงเมนูล่าง
    if (!on || !el || !chat) return;
    setAt({ x: 0, y: 0 });
    const composer = chat.querySelector<HTMLElement>(".composer");
    const fit = () => {
      const b = el.getBoundingClientRect();
      const end = composer ? composer.getBoundingClientRect().top : chat.matches(".chat") ? chat.getBoundingClientRect().bottom : pageEnd();
      const free = end - b.bottom - GAP * 2;
      if (free < MIN_H) return setBox(null);
      const h = Math.min(FULL_H, Math.floor(free));
      const w = Math.round(h * 0.75);
      setBox({ w, h, maxX: Math.max(0, b.width - GAP * 2 - w), maxY: Math.max(0, free - h) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    for (const x of [el, chat, composer]) if (x) ro.observe(x);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [on, bar, place]);

  if (!on) return { style: undefined, handlers: undefined };
  // at.x = ระยะไปทางซ้ายจากมุมขวาบน · จอเปลี่ยนขนาด = หนีบให้อยู่ในช่องเสมอ
  const x = Math.min(at.x, box?.maxX ?? 0);
  const y = Math.min(at.y, box?.maxY ?? 0);
  return {
    style: box ? { width: box.w, height: box.h, transform: `translate(${-x}px, ${y}px)` } : { width: 1, height: 1, opacity: 0, pointerEvents: "none" as const },
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        dragged.current = false;
        drag.current = { px: e.clientX, py: e.clientY, x, y, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d || !box) return;
        const dx = e.clientX - d.px;
        const dy = e.clientY - d.py;
        if (!d.moved && Math.hypot(dx, dy) < DRAG_MIN) return;
        d.moved = dragged.current = true;
        setAt({ x: Math.min(box.maxX, Math.max(0, d.x - dx)), y: Math.min(box.maxY, Math.max(0, d.y + dy)) });
      },
      onPointerUp: () => (drag.current = null),
      onPointerCancel: () => (drag.current = null),
      onClick: () => {
        if (!dragged.current) onTap();
      },
    },
  };
}

const REACT_KEY = /^__react/;
/** หน้าในแชท (เปลี่ยนหน้าแล้วสายไม่หลุด) · /chat/out = ออกเว็บนอก · /chat/api = ไฟล์ */
export const inChat = (to: URL, origin: string): boolean => to.origin === origin && (to.pathname === BASE_PATH || to.pathname.startsWith(`${BASE_PATH}/`)) && !/^\/chat\/(out|api)(\/|$)/.test(to.pathname);

/**
 * #call-stay: ระหว่างโทร ลิงก์ในแชทกดได้ตามปกติ (สายตามไป) · ลิงก์ออกนอกแชท = หน้าใหม่ทั้งหน้า สายหลุด → ถามก่อน ห้ามวางให้เงียบ ๆ
 * - ช่วง capture (ก่อนตัวจัดการของ Next/shell): ออกนอกแชท = ถาม · ลิงก์ในแชทที่ shell สร้าง (ไม่ใช่ของ React) = เปลี่ยนหน้าแบบไม่โหลดใหม่
 * - ช่วง bubble: <a> ธรรมดาของเราที่ไม่มีใครจัดการ (จะโหลดใหม่ทั้งหน้า) = เปลี่ยนหน้าแบบไม่โหลดใหม่
 * เปิดแท็บใหม่/ดาวน์โหลด/ลิงก์ในหน้าเดิม = ไม่ยุ่ง
 */
export function useLeaveAsk(on: boolean, text: string) {
  useEffect(() => {
    if (!on) return;
    const target = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
      const a = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement && !!n.href);
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || "stay" in a.dataset) return null; // data-stay = เปิดในหน้าเดิม (ตัวดูรูป)
      const to = new URL(a.href, location.href);
      if (!/^https?:$/.test(to.protocol) || (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search)) return null;
      return { a, to };
    };
    const soft = (e: MouseEvent, to: URL) => {
      e.preventDefault();
      chatGo((to.pathname.slice(BASE_PATH.length) || "/") + to.search + to.hash);
    };
    const capture = (e: MouseEvent) => {
      const x = target(e);
      if (!x) return;
      // โลโก้ในโหมด Super Apps = shell พากลับหน้าหลักของแอป (นอกแชท)
      if (inChat(x.to, location.origin) && !("arenaLogo" in x.a.dataset && isWaMode())) {
        if (Object.keys(x.a).some((k) => REACT_KEY.test(k))) return;
        e.stopImmediatePropagation();
        return soft(e, x.to);
      }
      if (window.confirm(text)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const bubble = (e: MouseEvent) => {
      const x = e.defaultPrevented ? null : target(e);
      if (x && inChat(x.to, location.origin)) soft(e, x.to);
    };
    window.addEventListener("click", capture, true);
    window.addEventListener("click", bubble);
    return () => {
      window.removeEventListener("click", capture, true);
      window.removeEventListener("click", bubble);
    };
  }, [on, text]);
}
