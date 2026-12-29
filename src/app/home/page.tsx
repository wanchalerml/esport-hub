import { AppShell } from "@/components/AppShell";
import { InstallBanner } from "@/components/Install";
import { PushPrompt } from "@/components/PushPrompt";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listChats } from "@/server/services/chats";
import { timelineOn } from "@/server/services/posts";
import { Logo } from "@/components/Logo";
import { Icon, iconButtonProps } from "@/components/Icon";
import { L } from "@/components/L";
import { ChatList } from "./ChatList";

export const dynamic = "force-dynamic";

/** หน้าแรกหลังล็อกอิน = รายการแชทแบบ WhatsApp (#esport-friends) */
export default async function HomePage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/home");
  const chats = await listChats(ctx);
  return (
    <AppShell
      title={u.navChats}
      tab="chats"
      isAdmin={me.is_app_admin}
      actions={
        <L href="/starred" {...iconButtonProps(u.msgStar.title)} data-testid="starred-link">
          <Icon name="star" />
        </L>
      }
      split={
        <div className="stack" style={{ textAlign: "center" }}>
          <Logo size={88} decorative className="hero-logo" />
          <p className="help">{u.selectChat}</p>
        </div>
      }
    >
      <InstallBanner u={u} />
      <PushPrompt u={u} />
      <ChatList u={u} chats={chats} timeline={timelineOn(ctx)} />
    </AppShell>
  );
}
