import { AppShell } from "@/components/AppShell";
import { InstallRow } from "@/components/Install";
import { L } from "@/components/L";
import { myFriendPolicy } from "@/server/services/friends";
import { FriendPolicy } from "./FriendPolicy";
import { LangSwitch } from "@/components/LangSwitch";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listMyBlocks } from "@/server/services/blocks";
import { listZones } from "@/server/services/profiles";
import { listMyReports } from "@/server/services/reports";
import { SettingsClient } from "./SettingsClient";
import { GamePrefs } from "./GamePrefs";
import { SafetySettings } from "./SafetySettings";
import { listCatalog, myGames } from "@/server/services/games";
import { Icon } from "@/components/Icon";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage("/settings");
  const [zones, blocks, reports, catalog, mine, policy] = await Promise.all([listZones(ctx), listMyBlocks(ctx), listMyReports(ctx), listCatalog(ctx), myGames(ctx), myFriendPolicy(ctx)]);
  return (
    <AppShell title={u.navSettings} tab="settings" isAdmin={me.is_app_admin}>
      <L href="/help" className="btn" style={{ marginBottom: 12 }}>
        <Icon name="book-open" size={20} /> {u.guideLink}
      </L>
      <GamePrefs u={u} zone={me.country_zone ?? "th"} names={Object.fromEntries(catalog.map((g) => [g.id, g.name]))} playing={mine.playing} favorites={mine.favorites} />
      <div style={{ height: 12 }} />
      <SettingsClient
        u={u}
        t={t}
        me={{ username: me.username, display_name: me.display_name, country_zone: me.country_zone, allow_stranger_dm: me.allow_stranger_dm, age_group: me.age_group }}
        zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        blocks={blocks}
        reports={reports}
      />
      <section className="card stack" style={{ marginTop: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{t.language}</h2>
        <LangSwitch locale={locale} label={t.language} wide />
        {locale !== "th" && locale !== "en" && <p className="help" style={{ margin: 0 }}>{t.langNote}</p>}
      </section>
      <section className="card stack" style={{ marginTop: 12 }}>
        <FriendPolicy u={u} initial={policy} />
      </section>
      <InstallRow u={u} />
      <SafetySettings u={u} />
      {me.is_app_admin && (
        <L href="/admin" className="btn" style={{ marginTop: 12 }}>
          <Icon name="shield" size={20} /> {u.adminPanel}
        </L>
      )}
    </AppShell>
  );
}
