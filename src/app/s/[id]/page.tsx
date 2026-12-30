import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listZones } from "@/server/services/profiles";
import { ageLockedChannels, getServer, listChannels, listMembers } from "@/server/services/servers";
import { AgeUnlock } from "@/components/AgeUnlock";
import { ServerClient } from "./ServerClient";
import { listServerEvents } from "@/server/services/games";
import { listBans, modLog } from "@/server/services/moderation";
import { ModerationPanel } from "./ModerationPanel";

export const dynamic = "force-dynamic";

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/s/${id}`);
  const server = await getServer(ctx, id).catch(() => null);
  const member = !!server?.my_role;
  // #chat-simple: เข้าร่วมใหม่ไม่ได้แล้ว → คนนอกกลับหน้าแชท (แอดมินแอปยังเปิดดูจากคิวรายงานได้)
  if (!server || (!member && !me.is_app_admin)) redirect("/home");
  const admin = server.my_role === "owner" || server.my_role === "admin";
  const [channels, members, zones, events, locked] = await Promise.all([
    member ? listChannels(ctx, id) : Promise.resolve([]),
    member ? listMembers(ctx, id) : Promise.resolve([]),
    listZones(ctx),
    member ? listServerEvents(ctx, id) : Promise.resolve([]),
    member ? ageLockedChannels(ctx, id) : Promise.resolve(0),
  ]);
  const [bans, log] = admin ? await Promise.all([listBans(ctx, id), modLog(ctx, id)]) : [[], []];
  return (
    <AppShell title={server.name} back="/home" tab="chats" isAdmin={me.is_app_admin}>
      <ServerClient
        u={u}
        t={t}
        me={me.id}
        server={server}
        channels={channels.map((c) => ({ id: c.id, name: c.name, topic: c.topic, unread: (c.last_message_at ?? 0) > (c.last_read_at ?? 0) }))}
        members={members}
        zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        events={events}
      />
      {locked > 0 && <section className="card stack" style={{ marginTop: 12 }}><p className="help" style={{ margin: 0 }}>{u.ageLockedNsfw}</p><AgeUnlock label={u.ageAskTitle} /></section>}
      {admin && (
        <ModerationPanel
          u={u}
          serverId={id}
          filterOn={server.profanity_filter === 1}
          bans={bans}
          log={log}
          channels={channels.map((c) => ({ id: c.id, name: c.name, nsfw: c.nsfw === 1, allowFiles: c.allow_files !== 0 }))}
        />
      )}
    </AppShell>
  );
}
