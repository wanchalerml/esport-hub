import { AppShell } from "@/components/AppShell";
import { InstallBanner } from "@/components/Install";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listChats } from "@/server/services/chats";
import { ChatList } from "./ChatList";

export const dynamic = "force-dynamic";

/** หน้าแรกหลังล็อกอิน = รายการแชทแบบ WhatsApp (#esport-friends) */
export default async function HomePage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/home");
  const chats = await listChats(ctx);
  return (
    <AppShell title={u.navChats} tab="chats" isAdmin={me.is_app_admin}>
      <InstallBanner u={u} />
      <ChatList u={u} chats={chats} />
    </AppShell>
  );
}
