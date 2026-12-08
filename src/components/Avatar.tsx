/** วงกลมตัวอักษรแรก (ไม่โหลดรูปภายนอก = ไม่มีคำขอเพิ่ม) */
export function Avatar({ name, size = 32 }: { name: string | null | undefined; size?: number }) {
  const s = (name ?? "?").trim() || "?";
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      aria-hidden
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
