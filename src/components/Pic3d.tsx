/**
 * ภาพ 3D ชุดเดียวกับการ์ดหน้าหลักของแอป (#ui-refresh-chat · issue #241) — ไฟล์อยู่ใน repo (public/ui-3d · สร้างด้วย scripts/ui-3d.py)
 * ใช้เฉพาะจุดใหญ่ (หน้าเข้าสู่ระบบ/หน้าว่าง) ไม่ใช้ในห้องแชท หน้าโทร หน้ากฎหมาย เมนู หรือปุ่มเล็ก · ขนาดใส่ใน HTML = หน้าไม่กระโดด · เป็นของตกแต่ง (alt ว่าง)
 * V = เปลี่ยนเลขเมื่อเปลี่ยนภาพ (URL ใหม่ ไม่ค้างแคช)
 */
const V = "1";
const PICS = { chat: [360, 338, 220], hello: [360, 340, 220], friends: [360, 315, 220] } as const; // กว้าง × สูงจริงของไฟล์จอใหญ่ · กว้างของไฟล์มือถือ (-m)

export function Pic3d({ name, width, eager }: { name: keyof typeof PICS; width: number; eager?: boolean }) {
  const [w, h, m] = PICS[name];
  return (
    <img
      src={`/chat/ui-3d/${name}.webp?v=${V}`}
      srcSet={`/chat/ui-3d/${name}-m.webp?v=${V} ${m}w, /chat/ui-3d/${name}.webp?v=${V} ${w}w`}
      sizes={`${width}px`}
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
