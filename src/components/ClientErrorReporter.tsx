"use client";
import { useEffect } from "react";
import { isForeignScript } from "@/lib/foreign-script";
import { jsErrorName, jsSrc, reportClientError, stackSrc } from "@/lib/client-errors";

/** #client-error-log: window.onerror + unhandledrejection → รหัส js:<ชนิด> + ตำแหน่งโค้ด (ไม่ส่งข้อความ error/stack เต็ม) */
export function ClientErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // error โหลดไฟล์ (img/script) ไม่ใช่ ErrorEvent ของโค้ด · สคริปต์ข้ามโดเมน = "Script error." ไม่มีที่มา → ข้าม
      if (!e.filename && !e.error) return;
      if (isForeignScript(e.filename) || /cloudflareinsights\.com\//.test(e.error instanceof Error ? (e.error.stack ?? "") : "")) return; // สคริปต์นอกแอป (Web Analytics ที่ zone แทรก)
      reportClientError({ area: "js", code: `js:${jsErrorName(e.error)}`, src: jsSrc(e.filename, e.lineno, e.colno) ?? stackSrc(e.error) });
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (/cloudflareinsights\.com\//.test(e.reason instanceof Error ? (e.reason.stack ?? "") : "")) return;
      reportClientError({ area: "js", code: `unhandled:${jsErrorName(e.reason)}`, src: stackSrc(e.reason) });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
