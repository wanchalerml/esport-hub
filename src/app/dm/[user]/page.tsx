import { notFound, redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { roomPath, safeFromRoom } from "@/lib/room-from";
import { nameTapTarget } from "@/server/services/dm";
import { profileView } from "@/server/services/profile-settings";
import { MainNav } from "@/components/MainNav";
import { nameOf } from "@/components/Avatar";
import { ChatPane } from "../../c/[room]/ChatPane";
import { DmDraft } from "./DmDraft";

export const dynamic = "force-dynamic";

/**
 * #name-tap-dm: แตะชื่อ/รูปผู้ส่ง → /dm/<user>?from=<ห้อง>
 * มีห้องเดิม → ห้องเดิม · ไม่มี + ทักได้ → หน้าร่าง (ห้องสร้างตอนส่งข้อความแรก) · ทักไม่ได้ → โปรไฟล์ (+ ปุ่มเพิ่มเพื่อน)
 */
export default async function DmToPage({ params, searchParams }: { params: Promise<{ user: string }>; searchParams: Promise<{ from?: string; call?: string }> }) {
  const { user } = await params;
  const sp = await searchParams;
  const from = safeFromRoom(sp.from);
  const { u } = await getDict();
  const { ctx } = await requirePage(`/dm/${user}`);
  const target = await nameTapTarget(ctx, user).catch(() => null);
  if (!target) notFound();
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (target.kind === "self") redirect(from ? roomPath(from) : "/home");
  if (target.kind === "profile") redirect(`/u/${user}${q.size ? `?${q}` : ""}`);
  if (target.kind === "room") {
    if (sp.call === "voice" || sp.call === "video") q.set("call", sp.call);
    redirect(`${roomPath(`dm:${target.id}`)}${q.size ? `?${q}` : ""}`);
  }
  const p = await profileView(ctx, user).catch(() => null);
  if (!p) notFound();
  return (
    <div className="room-shell">
      <MainNav u={u} tab="chats" />
      <aside className="room-list">
        <ChatPane u={u} active="" />
      </aside>
      <DmDraft u={u} userId={user} name={nameOf(p)} avatar={p.avatar ?? null} back={from ? roomPath(from) : "/home"} from={from} />
    </div>
  );
}
