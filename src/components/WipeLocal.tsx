"use client";
import { useEffect } from "react";
import { wipeLocal } from "@/lib/local-store";

/** หน้าเข้าสู่ระบบ (#esport-instant): ไม่มีผู้ใช้ในเครื่อง = ล้างแชท/หน้าที่เก็บไว้ (session หมด/ถูกแบน/ลบบัญชี/เปลี่ยนคน) */
export function WipeLocal() {
  useEffect(() => {
    void wipeLocal();
  }, []);
  return null;
}
