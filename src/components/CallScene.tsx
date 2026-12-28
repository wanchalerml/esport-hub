import type { ReactNode } from "react";

/**
 * #call-ui: ตัวละคร + พื้นหลังของหน้าสาย (แบบ ข "เพื่อนใส่หูฟัง") — ทุกอย่างของ "แบบ" อยู่ที่นี่กับกฎ .scene-* ใน globals.css
 * เปลี่ยนเป็นแบบอื่น = แก้ไฟล์นี้ไฟล์เดียว หน้าสายส่งแค่รูปโปรไฟล์ (children) กับสถานะ
 * ตัวละครวาดเอง ไม่ใช้ตัวการ์ตูน/ไอคอนของแบรนด์อื่น · ขยับด้วย transform/opacity เท่านั้น · ลดการเคลื่อนไหว = นิ่ง
 */
export function CallScene({ mood, children }: { mood: "still" | "ring" | "live"; children: ReactNode }) {
  return (
    <>
      <div className="scene-back" aria-hidden="true" />
      <div className="scene-stage" data-mood={mood} data-testid="call-scene">
        <div className="scene-box">
          {mood === "live" && (
            <>
              <svg className="scene-note" aria-hidden="true" viewBox="0 0 24 24" fill="#FF7A59">
                <path d="M12 20.5S3 15.3 3 9a4.7 4.7 0 0 1 9-1.9A4.7 4.7 0 0 1 21 9c0 6.3-9 11.5-9 11.5z" />
              </svg>
              <svg className="scene-note two" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#7C3AED" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18V5l11-2v13" />
                <circle cx="6.5" cy="18" r="2.5" fill="#7C3AED" />
                <circle cx="17.5" cy="16" r="2.5" fill="#7C3AED" />
              </svg>
            </>
          )}
          <div className="scene-buddy">
            <svg aria-hidden="true" viewBox="0 0 170 200" fill="none" stroke="#14213D" strokeWidth="9" strokeLinecap="round">
              <path d="M62 168v20M108 168v20" />
              <path d="M54 192h12M104 192h12" strokeWidth="12" />
              <path d="M20 118C4 126 0 140 2 152" />
              <path className="scene-arm" d="M146 134c22 2 40-12 44-38" />
              <path d="M18 92C18 40 46 12 85 12s67 28 67 80" stroke="#1E4DD4" strokeWidth="13" />
            </svg>
            <div className="scene-face">{children}</div>
            <i className="scene-cup" aria-hidden="true" />
            <i className="scene-cup right" aria-hidden="true" />
          </div>
        </div>
      </div>
    </>
  );
}
