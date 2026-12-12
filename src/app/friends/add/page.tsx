import { friendLinkOrigin } from "@/lib/friend-link";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import * as F from "@/server/services/friends";
import { FriendsClient } from "../FriendsClient";

export const dynamic = "force-dynamic";

/** เพิ่มเพื่อน (#esport-add-friend): QR/ลิงก์ของฉัน · แชร์/คัดลอก · สร้างใหม่/ปิด · สแกน QR · ค้น @username */
export default async function AddFriendPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/friends/add");
  const [friends, requests, link] = await Promise.all([F.listFriends(ctx), F.listFriendRequests(ctx), F.myFriendLink(ctx)]);
  const h = await headers();
  const origin = ctx.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return (
    <AppShell title={u.addFriend} back="/friends" tab="friends" isAdmin={me.is_app_admin}>
      <FriendsClient u={u} origin={friendLinkOrigin(ctx.env, origin)} initial={{ friends, requests, link }} teen={me.age_group === "teen"} mode="add" />
    </AppShell>
  );
}
