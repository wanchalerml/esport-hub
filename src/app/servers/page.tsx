import { AppShell } from "@/components/AppShell";
import { L } from "@/components/L";
import { Avatar } from "@/components/Avatar";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listChannels, listMyServers } from "@/server/services/servers";
import { HomeForms } from "./HomeForms";
import { Icon } from "@/components/Icon";

export const dynamic = "force-dynamic";

/** เซิร์ฟเวอร์ของฉัน + สร้าง/เข้าร่วม + ลิงก์ Discover (#esport-friends ย้ายจาก /home) */
export default async function ServersPage() {
  const { t, u } = await getDict();
  const { ctx, me } = await requirePage("/servers");
  const mine = await listMyServers(ctx);
  const servers = await Promise.all(
    mine.map(async (s) => {
      const ch = await listChannels(ctx, s.id);
      return { ...s, unread: ch.some((c) => (c.last_message_at ?? 0) > (c.last_read_at ?? 0)), first: ch[0]?.id };
    }),
  );
  return (
    <AppShell title={u.navServers} tab="servers" isAdmin={me.is_app_admin}>
      <p className="help" style={{ marginTop: 0 }}>
        {t.welcome}, <strong>{me.display_name ?? me.username}</strong> · @{me.username} · {me.country_zone?.toUpperCase()}
        {me.age_group === "teen" ? " · teen" : ""}
      </p>
      <L href="/discover" className="btn" style={{ marginBottom: 12 }}>
        <Icon name="compass" size={20} /> {u.discoverServers}
      </L>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {servers.length === 0 && <p className="help">{t.noServers}</p>}
        {servers.map((s) => (
          <L key={s.id} href={`/s/${s.id}`} className="row">
            <Avatar name={s.name} />
            <span className="grow">
              <strong>{s.name}</strong>
              <br />
              <span className="help">
                {s.member_count} {u.membersCount} · {s.my_role}
              </span>
            </span>
            {s.unread && <span className="dot" aria-label="unread" />}
          </L>
        ))}
      </section>
      <HomeForms t={t} zone={me.country_zone ?? "th"} />
    </AppShell>
  );
}
