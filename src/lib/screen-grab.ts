"use client";
/**
 * #ai-ask-screenshot: จับภาพหน้าจอ 1 เฟรมด้วย getDisplayMedia (คอม) → File รูป → ส่งต่อระบบแนบรูปเดิมของห้อง AI
 * - ผู้ใช้เลือกจอ/หน้าต่าง/แท็บเองในหน้าต่างของเบราว์เซอร์ · ได้เฟรมแล้วหยุดแชร์ทันที (ไม่เก็บสตรีม)
 * - มือถือไม่มี getDisplayMedia → ผู้เรียกเปิดคลังรูปแทน (ภาพหน้าจอที่ถ่ายด้วยปุ่มเครื่อง)
 */
export function canGrabScreen(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  if (window.matchMedia?.("(pointer: coarse)").matches) return false; // มือถือ/แท็บเล็ต = เลือกจากคลังรูป
  const md = navigator.mediaDevices as (MediaDevices & { getDisplayMedia?: unknown }) | undefined;
  return typeof md?.getDisplayMedia === "function";
}

export async function grabScreen(name = "screenshot"): Promise<File> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.srcObject = stream;
    // รอเฟรมจริง (มีขนาดภาพแล้ว) ก่อนวาด
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error("screen_failed"));
      void v.play().catch(reject);
    });
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (!blob) throw new Error("screen_failed");
    return new File([blob], `${name}.png`, { type: "image/png" });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
