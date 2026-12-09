"use client";
import { useState } from "react";

/**
 * รูปโปรไฟล์: มี src (ตาม avatar_mode จาก API) → <img> · ไม่มี/โหลดพลาด → วงกลมตัวอักษรแรก (#chat-buttons-check)
 * src มาจาก API ของเราเท่านั้น (/chat/m/a/… หรือรูป Google ที่ CSP อนุญาต)
 */
export function Avatar({ name, size = 32, src }: { name: string | null | undefined; size?: number; src?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const s = (name ?? "?").trim() || "?";
  if (src && broken !== src)
    return (
      <img
        className="avatar-pic"
        src={src}
        alt=""
        aria-hidden
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(src)}
        style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flex: "none", background: "var(--line)" }}
      />
    );
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      aria-hidden
      className="avatar-letter"
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: `hsl(${h} 55% 30%)`, // ตัวขาวบนทุกเฉด ≥ 4.7:1 (AA · #arena-theme-rrevx-chat)
        color: "#fff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: size * 0.45,
        flex: "none",
      }}
    >
      {[...s][0]?.toUpperCase()}
    </span>
  );
}

export const nameOf = (p: { display_name?: string | null; username?: string | null } | undefined, fallback = "?") =>
  p?.display_name || p?.username || fallback;
