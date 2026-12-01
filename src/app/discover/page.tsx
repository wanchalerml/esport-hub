import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listZones } from "@/server/services/profiles";
import { discoverServers, listMyServers } from "@/server/services/servers";

export const dynamic = "force-dynamic";

/** Discover: เซิร์ฟเวอร์สาธารณะกรองตามโซน (ค่าเริ่มต้น = โซนของฉัน) */
export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  const { u, locale } = await getDict();
  const { ctx, me } = await requirePage("/discover");
  const sp = await searchParams;
  const zone = sp.zone === "all" ? null : (sp.zone ?? me.country_zone ?? null);
  const [zones, servers, mine] = await Promise.all([listZones(ctx), discoverServers(ctx, zone), listMyServers(ctx)]);
  const mineIds = new Set(mine.map((s) => s.id));
  return (
    <AppShell title={u.navDiscover} tab="discover" isAdmin={me.is_app_admin}>
      <form className="inline" method="get">
        <select name="zone" defaultValue={zone ?? "all"} aria-label={u.zone}>
          <option value="all">{u.allZones}</option>
          {zones.map((z) => (
            <option key={z.code} value={z.code}>{locale === "th" ? z.name_th : z.name_en}</option>
          ))}
        </select>
        <button className="btn-sm primary">OK</button>
      </form>
      <section className="card list" style={{ padding: "4px 16px", marginTop: 12 }}>
        {servers.length === 0 && <p className="help">{u.noResults}</p>}
        {servers.map((s) => (
          <L key={s.id} href={`/s/${s.id}`} className="row">
            <Avatar name={s.name} />
            <span className="grow">
              <strong>{s.name}</strong>
              <br />
              <span className="help">
                {s.member_count} {u.membersCount} · {s.country_zone.toUpperCase()}
                {s.description ? ` · ${s.description}` : ""}
              </span>
            </span>
            <span className="badge">{mineIds.has(s.id) ? u.open : u.joinServer}</span>
          </L>
        ))}
      </section>
    </AppShell>
  );
}
