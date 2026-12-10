import { AppShell } from "@/components/AppShell";
import { InstallBanner } from "@/components/Install";
import { PushPrompt } from "@/components/PushPrompt";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listChats } from "@/server/services/chats";
import { Logo } from "@/components/Logo";
import { ChatList } from "./ChatList";
import { AvatarNudge } from "./AvatarNudge";
import { avatarNudge } from "@/server/services/profile-settings";

export const dynamic = "force-dynamic";

/** หน้าแรกหลังล็อกอิน = รายการแชทแบบ WhatsApp (#esport-friends) */
export default async function HomePage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/home");
  const [chats, nudge] = await Promise.all([listChats(ctx), avatarNudge(ctx)]);
  return (
    <AppShell
      title={u.navChats}
      tab="chats"
      isAdmin={me.is_app_admin}
      split={
        <div className="stack" style={{ textAlign: "center" }}>
          <Logo size={88} decorative className="hero-logo" />
          <p className="help">{u.selectChat}</p>
        </div>
      }
    >
      <InstallBanner u={u} />
      <PushPrompt u={u} />
      {nudge && <AvatarNudge u={u} photo={nudge} />}
      <ChatList u={u} chats={chats} />
    </AppShell>
  );
}
