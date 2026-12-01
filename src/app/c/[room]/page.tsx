import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { roomInfo } from "@/server/services/directory";
import { listStickerPacks } from "@/server/services/stickers";
import { ChatRoomClient } from "./ChatRoomClient";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ room: string }> }) {
  const raw = (await params).room;
  const room = decodeURIComponent(raw);
  const { u, t } = await getDict();
  const { ctx, me } = await requirePage(`/c/${raw}`);
  const info = await roomInfo(ctx, room).catch(() => null);
  if (!info) notFound();
  const packs = await listStickerPacks(ctx);
  return (
    <ChatRoomClient
      u={u}
      placeholder={t.messagePlaceholder}
      deletedText={t.deleted}
      sendText={t.send}
      me={me.id}
      info={info}
      back={info.kind === "channel" ? `/s/${info.serverId}` : "/dm"}
      packs={packs}
    />
  );
}
