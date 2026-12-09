import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listZones } from "@/server/services/profiles";
import { ageLockedChannels, getServer, listChannels, listInvites, listMembers } from "@/server/services/servers";
import { AgeUnlock } from "@/components/AgeUnlock";
import { ServerClient } from "./ServerClient";
import { listCatalog, listServerEvents } from "@/server/services/games";
import { listBans, modLog } from "@/server/services/moderation";
import { ModerationPanel } from "./ModerationPanel";

export const dynamic = "force-dynamic";

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/s/${id}`);
  const server = await getServer(ctx, id).catch(() => null);
  if (!server) notFound();
  const member = !!server.my_role;
  const admin = server.my_role === "owner" || server.my_role === "admin";
  const [channels, members, invites, zones, events, catalog, locked] = await Promise.all([
    member ? listChannels(ctx, id) : Promise.resolve([]),
    member ? listMembers(ctx, id) : Promise.resolve([]),
    admin ? listInvites(ctx, id) : Promise.resolve([]),
    listZones(ctx),
    member ? listServerEvents(ctx, id) : Promise.resolve([]),
    admin ? listCatalog(ctx) : Promise.resolve([]),
    member ? ageLockedChannels(ctx, id) : Promise.resolve(0),
  ]);
  const [bans, log] = admin ? await Promise.all([listBans(ctx, id), modLog(ctx, id)]) : [[], []];
  return (
    <AppShell title={server.name} back="/servers" tab="servers" isAdmin={me.is_app_admin}>
      <ServerClient
        u={u}
        t={t}
        me={me.id}
        server={{ ...server, is_discoverable: server.is_discoverable === 1 }}
        channels={channels.map((c) => ({ id: c.id, name: c.name, topic: c.topic, unread: (c.last_message_at ?? 0) > (c.last_read_at ?? 0) }))}
        members={members}
        invites={invites as { code: string; max_uses: number | null; uses: number; expires_at: number | null; revoked_at: number | null }[]}
        zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        events={events}
        catalog={catalog.map((g) => ({ id: g.id, name: g.name }))}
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
