/**
 * ภาพ 3D ชุดเดียวกับการ์ดหน้าหลักของแอป (#ui-refresh-chat · issue #241) — ไฟล์อยู่ใน repo (public/ui-3d)
 * chat = หน้าเข้าสู่ระบบ · ที่เหลือ = อิ๊กซี่ในหน้าว่าง 5 หน้า (#ixzy-empty · issue #256 · ต้นฉบับ: สาขา claude/ixzy-assets โฟลเดอร์ design/ixzy ห้ามแก้รูปทรงหรือสี)
 * ใช้เฉพาะจุดใหญ่ (หน้าเข้าสู่ระบบ/หน้าว่าง) ไม่ใช้ในห้องแชท หน้าโทร หน้ากฎหมาย เมนู หรือปุ่มเล็ก · ขนาดใส่ใน HTML = หน้าไม่กระโดด · เป็นของตกแต่ง (alt ว่าง)
 * V = เปลี่ยนเลขเมื่อเปลี่ยนภาพ (URL ใหม่ ไม่ค้างแคช)
 */
const V = "2";
const PICS = {
  chat: [360, 338, 220],
  "tour-chat": [480, 428, 300],
  "empty-friends": [338, 480, 211],
  "empty-group": [416, 480, 260],
  "empty-timeline": [480, 454, 300],
  "empty-star": [350, 480, 219],
} as const; // กว้าง × สูงจริงของไฟล์จอใหญ่ · กว้างของไฟล์มือถือ (-m)

export function Pic3d({ name, width, eager }: { name: keyof typeof PICS; width: number; eager?: boolean }) {
  const [w, h, m] = PICS[name];
  return (
    <img
      src={`/chat/ui-3d/${name}.webp?v=${V}`}
      srcSet={`/chat/ui-3d/${name}-m.webp?v=${V} ${m}w, /chat/ui-3d/${name}.webp?v=${V} ${w}w`}
      // หน้าว่าง: มือถือใช้ไฟล์เล็กเสมอแม้จอ 3 เท่า (≤ 13 KB ต่อหน้า)
      sizes={name === "chat" ? `${width}px` : `(max-width: 640px) ${Math.round(m / 3)}px, ${width}px`}
      width={width}
      height={Math.round((width * h) / w)}
      alt=""
      className="pic3d"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      data-pic={name}
    />
  );
}
