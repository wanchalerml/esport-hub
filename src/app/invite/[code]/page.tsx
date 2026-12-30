import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { IconTile } from "@/components/IconTile";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { invitePreview } from "@/server/services/directory";
import { serverRole } from "@/server/authz";
import { JoinButton } from "./JoinButton";

export const dynamic = "force-dynamic";

/** หน้าลิงก์เชิญ /invite/<code> */
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/invite/${code}`);
  const inv = await invitePreview(ctx, code).catch(() => null);
  const already = inv ? !!(await serverRole(ctx.db, inv.server_id, ctx.userId)) : false;
  return (
    <AppShell title={u.joinServer} back="/servers" tab="servers" isAdmin={me.is_app_admin}>
      <section className="card stack" style={{ textAlign: "center" }}>
        {!inv ? (
          <>
            <IconTile name="link" tone="orange" size={64} />
            <p className="err" style={{ margin: "12px 0 0" }}>{u.inviteInvalid}</p>
            <L href="/servers" className="btn">{u.navServers}</L>
          </>
        ) : (
          <>
            <p className="help" style={{ margin: 0 }}>{u.invitedTo}</p>
            <div><Avatar name={inv.name} size={80} /></div>
            <h2 style={{ margin: 0 }}>{inv.name}</h2>
            {inv.description && <p style={{ margin: 0 }}>{inv.description}</p>}
            <p className="help ilabel"><Icon name="users" size={16} /> {inv.member_count} {u.membersCount} · {inv.country_zone.toUpperCase()}</p>
            <JoinButton code={code} serverId={inv.server_id} already={already} label={already ? u.open : u.joinServer} errorText={u.error} />
          </>
        )}
      </section>
    </AppShell>
  );
}
