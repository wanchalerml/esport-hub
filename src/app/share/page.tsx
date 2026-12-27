import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { parseShare } from "@/lib/share";
import { listChats } from "@/server/services/chats";
import { ShareClient } from "./ShareClient";

export const dynamic = "force-dynamic";

/**
 * #arena-share-target: /share?app=superapp&lang=&url=&text=&title= (ปุ่มแชร์ของ RRevX/Super Apps + share target ของ PWA/shell)
 * ต้องล็อกอิน (ยังไม่ล็อกอิน → /login แล้วกลับมาหน้านี้) · ลิงก์ต้องอยู่ใน SHARE_SITES · เลือกเพื่อน/ห้อง → ส่งข้อความ
 */
export default async function SharePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const q = new URLSearchParams();
  // app=superapp (โหมด shell) ส่งต่อผ่านหน้า login แล้วกลับมา · ?lang= ถูกแปลงเป็น cookie ทั้งเว็บก่อนถึงหน้านี้ (langFromQuery)
  // inbox = ภาพที่ service worker รับจากเมนูแชร์ไว้ในเครื่อง (#android-share-fallback) · ส่งต่อผ่าน login ด้วย
  for (const k of ["app", "url", "text", "title", "inbox", "shareErr"]) if (one(k)) q.set(k, one(k)!);
  const inbox = /^[a-z0-9]{1,12}$/.test(one("inbox") ?? "") ? one("inbox") : null;
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/share${q.size ? `?${q}` : ""}`);
  const share = parseShare({ url: one("url"), text: one("text"), title: one("title") });
  const chats = share.url || inbox ? await listChats(ctx) : [];
  return (
    <AppShell title={inbox ? u.shareImages : u.shareTitle} tab="chats" back="/home" isAdmin={me.is_app_admin}>
      <ShareClient u={u} share={share} inbox={inbox} lost={one("shareErr") === "1"} chats={chats.map((c) => ({ room: c.room, kind: c.kind, title: c.title, subtitle: c.subtitle, avatar_url: c.avatar_url }))} />
    </AppShell>
  );
}
