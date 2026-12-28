import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar, nameOf } from "@/components/Avatar";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { relationTo } from "@/server/services/directory";
import { publicGames } from "@/server/services/games";
import { L } from "@/components/L";
import { relationWith } from "@/server/services/friends";
import { mayShareContact } from "@/server/services/contacts";
import { profileView } from "@/server/services/profile-settings";
import { ProfileActions } from "./ProfileActions";
import { Icon } from "@/components/Icon";
import { roomPath, safeFromRoom } from "@/lib/room-from";

export const dynamic = "force-dynamic";

/**
 * โปรไฟล์ (#esport-profile) — ไม่มีวันเกิด/อายุ · ผู้เยาว์/ตั้ง "เฉพาะเพื่อน" = คนนอกเห็นแค่ชื่อ
 * ?as=public (เจ้าของ) = ดูแบบที่คนแปลกหน้าเห็น
 */
export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ as?: string; from?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const asStranger = sp.as === "public";
  const from = safeFromRoom(sp.from); // #name-tap-dm: มาจากแตะชื่อในห้องกลุ่ม → ← กลับห้องนั้น
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/u/${id}`);
  const p = await profileView(ctx, id, { asStranger: asStranger && id === me.id }).catch(() => null);
  if (!p) notFound();
  const [rel, games, friend, shareable] = await Promise.all([
    relationTo(ctx, id),
    p.show_playing ? publicGames(ctx, id) : Promise.resolve({ playing: null, favorites: [] }),
    id === me.id ? null : relationWith(ctx, id).catch(() => null),
    mayShareContact(ctx, me.id, id).catch(() => false), // #contact-card: ปุ่ม "แชร์คอนแทค" (ไม่บอกเหตุผลถ้าแชร์ไม่ได้)
  ]);
  return (
    <AppShell title={u.profile} back={asStranger ? "/settings/profile" : from ? roomPath(from) : "/home"} tab={null} isAdmin={me.is_app_admin}>
      {asStranger && <p className="banner" style={{ marginTop: 0 }}>{u.viewAsOthers}</p>}
      <section className="card stack" style={{ textAlign: "center", overflow: "hidden" }}>
        <div className={`banner-preview banner-${p.banner}`} aria-hidden />
        <div style={{ marginTop: -44 }}>
          {p.avatar ? <img className="avatar-img" src={p.avatar} alt="" width={80} height={80} /> : <Avatar name={nameOf(p)} size={72} />}
        </div>
        <h2 style={{ margin: 0 }}>{nameOf(p)}</h2>
        <p className="help" style={{ margin: 0 }}>@{p.username} · {p.country_zone?.toUpperCase()}</p>
        {p.status && (
          <p style={{ margin: 0 }}>
            {p.status.emoji} {p.status.text}
          </p>
        )}
        {p.bio && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.bio}</p>}
        {!p.full && <p className="help" style={{ margin: 0 }}>{u.profileLimited}</p>}
        {games.playing && (
          <p style={{ margin: 0 }}>
            <Icon name="gamepad-2" size={18} className="icon-inline" /> {u.playingNow}: <L href={`/g/${games.playing.slug}`}>{games.playing.name}</L>
          </p>
        )}
        {games.favorites.length > 0 && <p className="help" style={{ margin: 0 }}>{games.favorites.map((g) => g.name).join(" · ")}</p>}
        {p.handles.length > 0 && (
          <ul className="handles">
            {p.handles.map((h) => (
              <li key={h.game_id}>
                <span className="help">{h.name}</span> <strong>{h.handle}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>
      {id !== me.id && <ProfileActions u={u} userId={id} iBlocked={rel.iBlocked} friend={friend?.relation ?? null} requestId={friend?.requestId ?? null} contactShareable={shareable} />}
    </AppShell>
  );
}
