export const dynamic = "force-dynamic";

/**
 * #android-share-fallback: share_target แบบ POST (รับภาพได้) · ปกติ service worker รับไว้ก่อนถึงตรงนี้
 * ไม่มี service worker (เพิ่งติดตั้ง/ล้างข้อมูล) = ส่งต่อแค่ข้อความ/ลิงก์ไปหน้า /share + บอกว่าภาพไม่มา (ไม่เก็บไฟล์ที่เซิร์ฟเวอร์)
 */
export async function POST(req: Request) {
  const q = new URLSearchParams();
  const fd = await req.formData().catch(() => null);
  for (const k of ["title", "text", "url"]) {
    const v = fd?.get(k);
    if (typeof v === "string" && v) q.set(k, v.slice(0, 2000));
  }
  if (fd?.getAll("media").some((f) => typeof f !== "string")) q.set("shareErr", "1");
  return new Response(null, { status: 303, headers: { Location: `/chat/share${q.size ? `?${q}` : ""}`, "Cache-Control": "no-store" } });
}
