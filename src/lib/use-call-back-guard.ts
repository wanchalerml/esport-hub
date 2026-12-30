"use client";
import { useEffect, useRef } from "react";
import { backSettled, setCallAway } from "./back-layers";

type St = { __arenaCall?: string; __arenaCallBase?: string; __arenaLayer?: string } | null;
const state = () => window.history.state as St;
/** ขั้นของสายที่ยังไม่จบ · ที่เหลือในประวัติ = ขั้นค้างของสายที่จบไปแล้ว */
const alive = new Set<string>();

const pushStep = (marker: string) => {
  const { __arenaLayer: _layer, __arenaCallBase: _base, ...rest } = (window.history.state ?? {}) as Record<string, unknown>;
  void _layer;
  void _base;
  window.history.pushState({ ...rest, __arenaCall: marker }, "");
};

/**
 * #call-bg-keep-fix2: อยู่ในสาย/ห้องเสียง กดย้อนกลับ (เบราว์เซอร์ · แอป Android ที่เรียก goBack()) = อยู่หน้าเดิม สายไม่หลุด
 * - เริ่มสาย = เพิ่ม history 1 ขั้น (URL เดิม · คง state ของ Next ไว้ ไม่งั้น router โหลดหน้าใหม่)
 * - ย้อนมาโดน = เติมขั้นกลับ + onBlocked() (ขึ้นข้อความ "กำลังโทรอยู่ กดวางสายเพื่อจบ")
 * - สายจบ = ถอยขั้นของเราเอง (ถ้ายังบนสุด) ไม่ทิ้งขั้นค้าง
 * - ใช้ร่วมกับหน้าทับ (use-back-layer · back-layers): **ไม่ลงเป็น layer** → window.__arenaBack() ระหว่างสายยังคืน "background"
 *   (แอปพับ) · รูปเปิดซ้อนบนขั้นนี้ = ย้อนกลับปิดรูปก่อน (ถอยมาโดนขั้นของเรา = ไม่ทำอะไร) · รูปกำลังถอยขั้นของมัน = รอให้จบก่อนเพิ่มขั้น
 * - #call-stay (roam = สาย 1:1 ที่ไปหน้าอื่นได้): กันเฉพาะตอนถอยจากหน้าห้องของสาย · หน้าอื่น = ย้อนกลับปกติ ·
 *   กลับเข้าห้องผ่านลิงก์/แถบสาย = เพิ่มขั้นใหม่ให้หน้านั้น (จอเต็ม = ย่อ · ย่อแล้ว = ข้ามไปหน้าก่อนหน้า)
 */
export function useCallBackGuard(active: boolean, onBlocked: () => void, roam?: { here: boolean; full: boolean }) {
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  const roamRef = useRef(roam);
  roamRef.current = roam;
  const mark = useRef<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const marker = `call-${Math.random().toString(36).slice(2)}`;
    let on = true;
    let pushed = false;
    const onPop = () => {
      const s = state();
      if (!pushed || s?.__arenaCall === marker || s?.__arenaLayer) return;
      const r = roamRef.current;
      if (r && s?.__arenaCallBase !== marker && s?.__arenaCallBase !== `${marker}+`) return; // หน้าอื่นในแชท
      if (r && s?.__arenaCallBase === `${marker}+` && !r.full) return window.history.back(); // กลับเข้าห้องทีหลัง + ย่ออยู่ = ไปหน้าก่อนหน้า
      pushStep(marker);
      blocked.current();
    };
    void backSettled().then(() => {
      if (!on) return;
      alive.add(marker);
      mark.current = marker;
      if (roamRef.current) window.history.replaceState({ ...window.history.state, __arenaCallBase: marker }, "");
      pushStep(marker);
      pushed = true;
      window.addEventListener("popstate", onPop);
      if (roamRef.current) setCallAway(() => state()?.__arenaCall !== marker && !state()?.__arenaLayer);
    });
    return () => {
      on = false;
      mark.current = null;
      setCallAway(null);
      window.removeEventListener("popstate", onPop);
      const s = state();
      const layered = pushed && s?.__arenaCall === marker && !!s.__arenaLayer;
      if (!layered) alive.delete(marker); // แผ่นซ้อนอยู่ = เราถอยขั้นเองข้างล่าง ห้ามให้ skipStaleCallStep ถอยซ้ำ (ถอยเกินหน้าห้อง)
      if (!pushed || s?.__arenaCall !== marker) return;
      if (!layered) return window.history.back();
      // #call-ui: สายจบตอนแผ่นเพิ่มเติม/ตัวดูจอยังเปิด → แผ่นถอยขั้นของมันก่อน แล้วค่อยถอยขั้นของสาย (ไม่ทิ้งขั้นค้าง)
      setTimeout(() => {
        void backSettled().then(() => {
          const now = state();
          alive.delete(marker);
          if (now?.__arenaCall === marker && !now.__arenaLayer) window.history.back();
        });
      }, 0);
    };
  }, [active]);
  // กลับเข้าห้องของสายเป็นหน้าใหม่ในประวัติ (แตะแถบสาย/ลิงก์) → หน้านั้นต้องมีขั้นกันย้อนด้วย
  const here = !!roam?.here;
  useEffect(() => {
    if (!active || !here) return;
    let on = true;
    void backSettled().then(() => {
      const marker = mark.current;
      const s = state();
      if (!on || !marker || s?.__arenaCall || s?.__arenaCallBase || s?.__arenaLayer) return;
      window.history.replaceState({ ...window.history.state, __arenaCallBase: `${marker}+` }, "");
      pushStep(marker);
    });
    return () => {
      on = false;
    };
  }, [active, here]);
}

/** สายจบตอนอยู่หน้าอื่น = ขั้นของสายยังค้างใต้หน้านั้น → ย้อนมาโดน = ข้ามให้ (ไม่ต้องกดสองครั้ง) · วางใน layout ครั้งเดียว */
export function skipStaleCallStep(): () => void {
  const h = () => {
    const m = state()?.__arenaCall;
    if (m && !alive.has(m) && !state()?.__arenaLayer) window.history.back();
  };
  window.addEventListener("popstate", h);
  return () => window.removeEventListener("popstate", h);
}
