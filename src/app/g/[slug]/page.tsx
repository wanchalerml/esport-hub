import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { gamePage } from "@/server/services/games";
import { listLfg } from "@/server/services/lfg";
import { GameClient } from "./GameClient";
import { gameArt, LUMIVARA_ALT, LUMIVARA_ID, LUMIVARA_LOGO, lumivaraIcon } from "@/lib/game-art";

export const dynamic = "force-dynamic";

/** หน้าเกม: กลุ่มยอดนิยมในโซน · หาทีม (LFG) · กิจกรรมที่เซิร์ฟเวอร์ประกาศ */
export default async function GamePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ zone?: string }> }) {
  const { slug } = await params;
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/g/${slug}`);
  const zone = (await searchParams).zone ?? me.country_zone ?? "th";
  const page = await gamePage(ctx, slug, zone).catch(() => null);
  if (!page) notFound();
  const lfg = await listLfg(ctx, page.game.id, zone);
  const genres = JSON.parse(page.game.genres) as string[];
  const platforms = JSON.parse(page.game.platforms) as string[];
  return (
    <AppShell title={page.game.name} back={`/games?zone=${zone}`} tab="games" isAdmin={me.is_app_admin}>
      {page.game.id === LUMIVARA_ID && (
        <div className="lumi-hero">
          <img src={LUMIVARA_LOGO} alt={LUMIVARA_ALT} width={400} height={291} />
        </div>
      )}
      <section className="card inline" style={{ alignItems: "flex-start" }}>
        {page.game.id === LUMIVARA_ID ? (
          <img src={lumivaraIcon(128)} alt={LUMIVARA_ALT} width={72} height={72} style={{ borderRadius: 12 }} />
        ) : gameArt(page.game) ? (
          <img src={gameArt(page.game)!} alt="" width={72} height={96} style={{ borderRadius: 6, objectFit: "cover" }} />
        ) : (
          <Avatar name={page.game.name} size={72} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0 }}>{page.game.name}</h2>
          {page.game.is_affiliate === 1 && <span className="badge">{u.affiliateTitle}</span>}
          <p className="help" style={{ margin: "4px 0" }}>
            {[...genres, ...platforms].join(" · ")} · {zone.toUpperCase()}
          </p>
          {page.game.home && (
            <a className="btn-sm" href={page.game.home} target="_blank" rel="noopener noreferrer">
              {u.visitGame}
            </a>
          )}
        </div>
      </section>

      <h2 className="section-title">{u.popularGroups}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {page.servers.length === 0 && <p className="help">{u.noGroups}</p>}
        {page.servers.map((s) => (
          <L key={s.id} href={`/s/${s.id}`} className="row">
            <Avatar name={s.name} />
            <span className="grow">
              <strong>{s.name}</strong>
              <br />
              <span className="help">{s.member_count} {u.membersCount}</span>
            </span>
            <span className="badge">{s.is_member ? u.open : u.joinServer}</span>
          </L>
        ))}
      </section>

      <GameClient
        u={u}
        me={me.id}
        teen={me.age_group !== "adult"}
        slug={slug}
        gameId={page.game.id}
        zone={zone}
        hasGroups={page.servers.some((s) => !s.is_member)}
        lfg={lfg}
      />

      <h2 className="section-title">{u.events}</h2>
      <section className="card list" style={{ padding: "4px 16px" }}>
        {page.events.length === 0 && <p className="help">{u.noEvents}</p>}
        {page.events.map((e) => (
          <L key={e.id} href={`/s/${e.server_id}`} className="row">
            <span className="badge">{e.kind === "tournament" ? u.eventTournament : u.eventEvent}</span>
            <span className="grow">
              <strong>{e.title}</strong>
              <br />
              <span className="help">
                {new Date(e.starts_at).toLocaleString()} · {e.server_name}
              </span>
            </span>
          </L>
        ))}
      </section>
    </AppShell>
  );
}
