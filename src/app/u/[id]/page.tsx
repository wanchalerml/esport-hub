import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar, nameOf } from "@/components/Avatar";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { relationTo } from "@/server/services/directory";
import { getPublicProfile } from "@/server/services/profiles";
import { ProfileActions } from "./ProfileActions";

export const dynamic = "force-dynamic";

/** โปรไฟล์สาธารณะ (ไม่มีวันเกิด/อายุ) + ปุ่ม DM / บล็อก / รายงาน */
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/u/${id}`);
  const p = await getPublicProfile(ctx, id).catch(() => null);
  if (!p) notFound();
  const rel = await relationTo(ctx, id);
  return (
    <AppShell title={u.profile} back="/home" tab={null} isAdmin={me.is_app_admin}>
      <section className="card stack" style={{ textAlign: "center" }}>
        <div><Avatar name={nameOf(p)} size={72} /></div>
        <h2 style={{ margin: 0 }}>{nameOf(p)}</h2>
        <p className="help" style={{ margin: 0 }}>@{p.username} · {p.country_zone?.toUpperCase()}</p>
      </section>
      {id !== me.id && <ProfileActions u={u} userId={id} iBlocked={rel.iBlocked} />}
    </AppShell>
  );
}
