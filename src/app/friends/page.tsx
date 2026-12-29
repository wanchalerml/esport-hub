import { friendLinkOrigin } from "@/lib/friend-link";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import * as F from "@/server/services/friends";
import { timelineOn } from "@/server/services/posts";
import { L } from "@/components/L";
import { FriendsClient } from "./FriendsClient";

export const dynamic = "force-dynamic";

/** เพื่อน (#esport-friends · #esport-add-friend): ปุ่ม + เพิ่มเพื่อน · คำขอ · รายชื่อเพื่อน (QR/ลิงก์/สแกน/ค้นหา อยู่ที่ /friends/add) */
export default async function FriendsPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/friends");
  const [friends, requests, link] = await Promise.all([F.listFriends(ctx), F.listFriendRequests(ctx), F.myFriendLink(ctx)]);
  const h = await headers();
  const origin = ctx.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return (
    <AppShell title={u.navFriends} tab="friends" isAdmin={me.is_app_admin}>
      {timelineOn(ctx) && <L href="/timeline" className="btn" style={{ marginBottom: 12 }} data-testid="timeline-link">{u.timeline.title}</L>}
      <FriendsClient u={u} origin={friendLinkOrigin(ctx.env, origin)} initial={{ friends, requests, link }} teen={me.age_group === "teen"} />
    </AppShell>
  );
}
