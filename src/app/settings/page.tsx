import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listMyBlocks } from "@/server/services/blocks";
import { listZones } from "@/server/services/profiles";
import { listMyReports } from "@/server/services/reports";
import { SettingsClient } from "./SettingsClient";
import { GamePrefs } from "./GamePrefs";
import { SafetySettings } from "./SafetySettings";
import { listCatalog, myGames } from "@/server/services/games";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage("/settings");
  const [zones, blocks, reports, catalog, mine] = await Promise.all([listZones(ctx), listMyBlocks(ctx), listMyReports(ctx), listCatalog(ctx), myGames(ctx)]);
  return (
    <AppShell title={u.navSettings} tab="settings" isAdmin={me.is_app_admin}>
      <GamePrefs u={u} catalog={catalog.map((g) => ({ id: g.id, name: g.name }))} playing={mine.playing} favorites={mine.favorites} />
      <div style={{ height: 12 }} />
      <SettingsClient
        u={u}
        t={t}
        me={{ username: me.username, display_name: me.display_name, country_zone: me.country_zone, allow_stranger_dm: me.allow_stranger_dm, age_group: me.age_group }}
        zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        blocks={blocks}
        reports={reports}
      />
      <SafetySettings u={u} />
    </AppShell>
  );
}
