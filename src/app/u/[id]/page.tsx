import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar, nameOf } from "@/components/Avatar";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { relationTo } from "@/server/services/directory";
import { publicGames } from "@/server/services/games";
import { L } from "@/components/L";
import { relationWith } from "@/server/services/friends";
import { getPublicProfile } from "@/server/services/profiles";
import { ProfileActions } from "./ProfileActions";
import { Icon } from "@/components/Icon";

export const dynamic = "force-dynamic";

/** โปรไฟล์สาธารณะ (ไม่มีวันเกิด/อายุ) + ปุ่ม DM / บล็อก / รายงาน */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/u/${id}`);
  const p = await getPublicProfile(ctx, id).catch(() => null);
  if (!p) notFound();
  const [rel, games, friend] = await Promise.all([relationTo(ctx, id), publicGames(ctx, id), id === me.id ? null : relationWith(ctx, id).catch(() => null)]);
  return (
    <AppShell title={u.profile} back="/home" tab={null} isAdmin={me.is_app_admin}>
      <section className="card stack" style={{ textAlign: "center" }}>
        <div><Avatar name={nameOf(p)} size={72} /></div>
        <h2 style={{ margin: 0 }}>{nameOf(p)}</h2>
        <p className="help" style={{ margin: 0 }}>@{p.username} · {p.country_zone?.toUpperCase()}</p>
        {games.playing && (
          <p style={{ margin: 0 }}>
            <Icon name="gamepad-2" size={18} className="icon-inline" /> {u.playingNow}: <L href={`/g/${games.playing.slug}`}>{games.playing.name}</L>
          </p>
        )}
        {games.favorites.length > 0 && (
          <p className="help" style={{ margin: 0 }}>
            ⭐ {games.favorites.map((g) => g.name).join(" · ")}
          </p>
        )}
      </section>
      {id !== me.id && <ProfileActions u={u} userId={id} iBlocked={rel.iBlocked} friend={friend?.relation ?? null} requestId={friend?.requestId ?? null} />}
    </AppShell>
  );
}
