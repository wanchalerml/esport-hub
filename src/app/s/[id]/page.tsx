import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listZones } from "@/server/services/profiles";
import { getServer, listChannels, listInvites, listMembers } from "@/server/services/servers";
import { ServerClient } from "./ServerClient";

export const dynamic = "force-dynamic";

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/s/${id}`);
  const server = await getServer(ctx, id).catch(() => null);
  if (!server) notFound();
  const member = !!server.my_role;
  const admin = server.my_role === "owner" || server.my_role === "admin";
  const [channels, members, invites, zones] = await Promise.all([
    member ? listChannels(ctx, id) : Promise.resolve([]),
    member ? listMembers(ctx, id) : Promise.resolve([]),
    admin ? listInvites(ctx, id) : Promise.resolve([]),
    listZones(ctx),
  ]);
  return (
    <AppShell title={server.name} back="/home" tab="servers" isAdmin={me.is_app_admin}>
      <ServerClient
        u={u}
        t={t}
        me={me.id}
        server={{ ...server, is_discoverable: server.is_discoverable === 1 }}
        channels={channels.map((c) => ({ id: c.id, name: c.name, topic: c.topic, unread: (c.last_message_at ?? 0) > (c.last_read_at ?? 0) }))}
        members={members}
        invites={invites as { code: string; max_uses: number | null; uses: number; expires_at: number | null; revoked_at: number | null }[]}
        zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
      />
    </AppShell>
  );
}
