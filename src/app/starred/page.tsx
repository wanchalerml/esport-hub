import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listStars } from "@/server/services/stars";
import { StarredClient } from "./StarredClient";

export const dynamic = "force-dynamic";

/** #msg-pin-star: ข้อความที่ฉันติดดาวจากทุกห้อง (เห็นคนเดียว · เนื้อหาดึงสดจากห้องทุกครั้ง) */
export default async function StarredPage() {
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage("/starred");
  return (
    <AppShell title={u.msgStar.title} tab="chats" back="/home" isAdmin={me.is_app_admin}>
      <StarredClient u={u} first={await listStars(ctx)} locale={locale} deletedText={t.deleted} capability={ctx.env.MEDIA_CAPABILITY_URLS === "1"} />
    </AppShell>
  );
}
