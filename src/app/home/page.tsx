import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { getMyProfile } from "@/server/services/profiles";
import { discoverServers, listChannels, listMyServers } from "@/server/services/servers";
import { HomeClient } from "./HomeClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { t } = await getDict();
  const ctx = await pageCtx();
  if (!ctx.userId) redirect("/login");
  const me = await getMyProfile(ctx);
  if (!me.onboarded_at) redirect("/onboarding");
  if (me.account_status !== "active") redirect("/consent");
  const [mine, discover] = await Promise.all([listMyServers(ctx), discoverServers(ctx, me.country_zone)]);
  const servers = await Promise.all(
    mine.map(async (s) => ({ id: s.id, name: s.name, role: s.my_role, channels: (await listChannels(ctx, s.id)).map((c) => ({ id: c.id, name: c.name, unread: (c.last_message_at ?? 0) > (c.last_read_at ?? 0) })) })),
  );
  const mineIds = new Set(mine.map((s) => s.id));
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: 22 }}>
          {t.welcome}, {me.display_name ?? me.username}
        </h1>
        <p className="help">
          @{me.username} · {me.country_zone?.toUpperCase()} {me.age_group === "teen" ? "· teen" : ""}
        </p>
      </section>
      <HomeClient
        t={t}
        zone={me.country_zone ?? "th"}
        servers={servers}
        discover={discover.filter((s) => !mineIds.has(s.id)).map((s) => ({ id: s.id, name: s.name, members: s.member_count }))}
      />
    </main>
  );
}
