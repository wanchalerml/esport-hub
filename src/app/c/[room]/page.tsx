import { notFound, redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { roomAccess } from "@/server/authz";
import { ChatRoomClient } from "./ChatRoomClient";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ room: string }> }) {
  const { t } = await getDict();
  const ctx = await pageCtx();
  if (!ctx.userId) redirect("/login");
  const room = decodeURIComponent((await params).room);
  const access = await roomAccess(ctx.db, ctx.userId, room).catch(() => null);
  if (!access) notFound();
  return <ChatRoomClient t={t} room={room} me={ctx.userId} canPost={access.canPost} />;
}
