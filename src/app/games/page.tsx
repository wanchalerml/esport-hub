import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { affiliateGames, zoneRanking } from "@/server/services/games";
import { listZones } from "@/server/services/profiles";
import { Icon } from "@/components/Icon";
import { gameArt, LUMIVARA_ALT, LUMIVARA_ID, LUMIVARA_LOGO } from "@/lib/game-art";

export const dynamic = "force-dynamic";

/** เกมยอดนิยมต่อโซน + เกมในเครือ AaiixZ (แยก ไม่นับในอันดับ) */
export default async function GamesPage({ searchParams }: { searchParams: Promise<{ zone?: string }> }) {
  const { u, locale } = await getDict();
  const { ctx, me } = await requirePage("/games");
  const zone = (await searchParams).zone ?? me.country_zone ?? "th";
  const [zones, ranking, affiliates] = await Promise.all([listZones(ctx), zoneRanking(ctx, zone), affiliateGames(ctx)]);
  return (
    <AppShell title={u.gamesTitle} tab="games" isAdmin={me.is_app_admin}>
      <form className="inline" method="get">
        <select name="zone" defaultValue={zone} aria-label={u.zone}>
          {zones.map((z) => (
            <option key={z.code} value={z.code}>{locale === "th" ? z.name_th : z.name_en}</option>
          ))}
        </select>
        <button className="btn-sm primary">OK</button>
      </form>
      <p className="help">{u.gamesHint}</p>

      <section className="card list" style={{ padding: "4px 16px" }}>
        {ranking.length === 0 && <p className="help">{u.noGames}</p>}
        {ranking.map((r, i) => (
          <L key={r.gameId} href={`/g/${r.game.slug}?zone=${zone}`} className="row">
            <strong style={{ width: 22, textAlign: "right" }}>{i + 1}</strong>
            {gameArt(r.game, 32) ? <img src={gameArt(r.game, 32)!} alt="" width={32} height={42} style={{ borderRadius: 4, objectFit: "cover" }} loading="lazy" /> : <Avatar name={r.game.name} />}
            <span className="grow">
              <strong>{r.game.name}</strong>
              <br />
              <span className="help">
                {r.score} · <Icon name="users" size={14} className="icon-inline" /> {Math.round(r.parts.member * 100)}%
                {r.parts.twitch !== null && ` · Twitch ${Math.round(r.parts.twitch * 100)}%`}
                {r.parts.steam !== null && ` · Steam ${Math.round(r.parts.steam * 100)}%`}
              </span>
            </span>
          </L>
        ))}
      </section>

      {affiliates.length > 0 && (
        <>
          <h2 className="section-title">{u.affiliateTitle}</h2>
          <section className="card stack" aria-label={u.affiliateTitle}>
            <p className="help" style={{ margin: 0 }}>{u.affiliateNote}</p>
            {affiliates.map((a) => (
              <div key={a.id} className={a.id === LUMIVARA_ID ? "row lumi-card" : "row"}>
                {a.id === LUMIVARA_ID ? (
                  <L href={`/g/${a.slug}?zone=${zone}`} className="lumi-logo">
                    <img src={LUMIVARA_LOGO} alt={LUMIVARA_ALT} width={240} height={174} />
                  </L>
                ) : (
                  <Avatar name={a.name} />
                )}
                <span className="grow" style={{ whiteSpace: "normal" }}>
                  <L href={`/g/${a.slug}?zone=${zone}`} style={{ color: "inherit" }}><strong>{a.name}</strong></L>
                  {a.featured && <span className="badge" style={{ marginLeft: 6 }}>{u.featured}</span>}
                  <span className="badge" style={{ marginLeft: 6 }}>AaiixZ</span>
                </span>
                {a.home && (
                  <a className="btn-sm" href={a.home} target="_blank" rel="noopener noreferrer">
                    {u.visitGame}
                  </a>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </AppShell>
  );
}
