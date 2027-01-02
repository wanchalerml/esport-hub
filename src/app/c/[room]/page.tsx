import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listMyBlocks } from "@/server/services/blocks";
import { isFollowing, isPinned, peerTicks } from "@/server/services/chats";
import { roomInfo } from "@/server/services/directory";
import { relationWith } from "@/server/services/friends";
import { listStickerPacks } from "@/server/services/stickers";
import { isMuted } from "@/server/services/push";
import { toGroupOffer } from "@/server/services/server-to-group";
import { quickActions } from "@/server/services/composer";
import { lastSeenOf } from "@/server/services/presence";
import { MainNav } from "@/components/MainNav";
import { ChatPane } from "./ChatPane";
import { ChatRoomClient } from "./ChatRoomClient";
import { roomPath, safeFromRoom } from "@/lib/room-from";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params, searchParams }: { params: Promise<{ room: string }>; searchParams: Promise<{ from?: string }> }) {
  const raw = (await params).room;
  const from = safeFromRoom((await searchParams).from); // #name-tap-dm: มาจากแตะชื่อในห้องกลุ่ม → ← กลับห้องนั้น
  const room = decodeURIComponent(raw);
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/c/${raw}`);
  // คำขอ D1 ที่ไม่พึ่งกันยิงพร้อมกัน (#esport-speed) — สิทธิ์ห้องยังตรวจใน roomInfo ก่อนใช้ผลอื่น
  const [info, packs, muted, following, quick, pinned, myBlocks] = await Promise.all([
    roomInfo(ctx, room).catch(() => null),
    listStickerPacks(ctx, locale),
    isMuted(ctx, room).catch(() => false),
    room.startsWith("channel:") ? isFollowing(ctx, room).catch(() => false) : Promise.resolve(false),
    quickActions(ctx).catch(() => undefined),
    isPinned(ctx, room).catch(() => false),
    listMyBlocks(ctx).catch(() => []),
  ]);
  if (!info) notFound();
  // DM 1:1: คู่สนทนา + สถานะเพื่อน + เวลาอ่านล่าสุด (ติ๊กอ่านแล้ว)
  let peer: { id: string; isFriend: boolean; readAt: number | null; deliveredAt: number | null; iBlocked: boolean; lastSeen: number | null } | null = null;
  const other = info.kind === "dm" && !info.isGroup ? info.people.find((p) => p.id !== me.id) : undefined;
  if (other) {
    const [rel, ticks, lastSeen] = await Promise.all([relationWith(ctx, other.id).catch(() => null), peerTicks(ctx, room), lastSeenOf(ctx.db, other.id)]);
    peer = { id: other.id, isFriend: rel?.relation === "friends", readAt: ticks.readAt, deliveredAt: ticks.deliveredAt, iBlocked: myBlocks.some((b) => b.blocked_id === other.id), lastSeen };
  }
  // #server-to-group: แถบชวนย้ายไปกลุ่มแชท (เฉพาะห้องเซิร์ฟเวอร์เดิม)
  const toGroup = info.serverId ? await toGroupOffer(ctx, info.serverId).catch(() => null) : null;
  // แท็บเล็ต ≥768: รายการแชท + ห้อง · คอม ≥1024: + แถบเมนูซ้าย · ≥1440: + แผงรายละเอียด (ใน ChatRoomClient)
  return (
    <div className="room-shell">
      <MainNav u={u} tab="chats" />
      <aside className="room-list">
        <ChatPane u={u} active={room} />
      </aside>
      <ChatRoomClient
        u={u}
        placeholder={t.messagePlaceholder}
        placeholderShort={t.messagePlaceholderShort}
        deletedText={t.deleted}
        sendText={t.send}
        me={me.id}
        info={info}
        back={from && from !== room ? roomPath(from) : info.kind === "channel" ? `/s/${info.serverId}` : "/home"}
        toGroup={toGroup}
        packs={packs}
        peer={peer}
        following={following}
        muted={muted}
        quick={quick}
        pinned={pinned}
        locale={locale}
        liveOn={!!other && ctx.env.LIVE_LOCATION_ENABLED === "1"}
        blockedIds={myBlocks.map((b) => b.blocked_id)}
      />
    </div>
  );
}
