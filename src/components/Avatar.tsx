import { AvatarImg } from "./AvatarImg";
import { LETTER_FG, letterColor } from "@/lib/avatar-color";

/**
 * รูปโปรไฟล์: มี src (ตาม avatar_mode จาก API) → <img> · ไม่มี/โหลดพลาด → วงกลมตัวอักษรแรก (#chat-buttons-check)
 * src มาจาก API ของเราเท่านั้น (/chat/m/a/… หรือรูป Google ที่ CSP อนุญาต)
 * ไฟล์นี้ต้องไม่เป็น "use client" (หน้า server เรียก nameOf ได้) — ส่วนที่มี state อยู่ใน AvatarImg
 */
export function Avatar({ name, size = 32, src, seed }: { name: string | null | undefined; size?: number; src?: string | null; seed?: string | null }) {
  const s = (name ?? "?").trim() || "?";
  const letter = (
    <span
      aria-hidden
      className="avatar-letter"
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: letterColor(seed || s),
        color: LETTER_FG,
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
  return src ? <AvatarImg src={src} size={size} fallback={letter} /> : letter;
}

export const nameOf = (p: { display_name?: string | null; username?: string | null } | undefined, fallback = "?") =>
  p?.display_name || p?.username || fallback;
