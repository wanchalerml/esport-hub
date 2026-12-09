"use client";
import { useState, type ReactNode } from "react";

/** <img> รูปโปรไฟล์ · โหลดพลาด → แสดง fallback (วงกลมตัวอักษร) แทน (#chat-buttons-check) */
export function AvatarImg({ src, size, fallback }: { src: string; size: number; fallback: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (broken === src) return <>{fallback}</>;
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
}
