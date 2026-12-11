import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listMyBlocks } from "@/server/services/blocks";
import { isFollowing, isPinned, peerTicks } from "@/server/services/chats";
import { roomInfo } from "@/server/services/directory";
import { relationWith } from "@/server/services/friends";
import { listStickerPacks } from "@/server/services/stickers";
import { isMuted } from "@/server/services/push";
import { quickActions } from "@/server/services/composer";
import { lastSeenOf, presenceOf } from "@/server/services/presence";
import { MainNav } from "@/components/MainNav";
import { ChatPane } from "./ChatPane";
import { ChatRoomClient } from "./ChatRoomClient";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ room: string }> }) {
  const raw = (await params).room;
  const room = decodeURIComponent(raw);
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/c/${raw}`);
  // คำขอ D1 ที่ไม่พึ่งกันยิงพร้อมกัน (#esport-speed) — สิทธิ์ห้องยังตรวจใน roomInfo ก่อนใช้ผลอื่น
  const [info, packs, muted, following, quick, pinned] = await Promise.all([
    roomInfo(ctx, room).catch(() => null),
    listStickerPacks(ctx),
    isMuted(ctx, room).catch(() => false),
    room.startsWith("channel:") ? isFollowing(ctx, room).catch(() => false) : Promise.resolve(false),
    quickActions(ctx).catch(() => undefined),
    isPinned(ctx, room).catch(() => false),
  ]);
  if (!info) notFound();
  // DM 1:1: คู่สนทนา + สถานะเพื่อน + เวลาอ่านล่าสุด (ติ๊กอ่านแล้ว)
  let peer: { id: string; isFriend: boolean; readAt: number | null; deliveredAt: number | null; iBlocked: boolean; lastSeen: number | null; presence: boolean } | null = null;
  const other = info.kind === "dm" && !info.isGroup ? info.people.find((p) => p.id !== me.id) : undefined;
  if (other) {
    const [rel, ticks, blocks, lastSeen] = await Promise.all([relationWith(ctx, other.id).catch(() => null), peerTicks(ctx, room), listMyBlocks(ctx), lastSeenOf(ctx, other.id)]);
    peer = { id: other.id, isFriend: rel?.relation === "friends", readAt: ticks.readAt, deliveredAt: ticks.deliveredAt, iBlocked: blocks.some((b) => b.blocked_id === other.id), lastSeen: lastSeen ?? null, presence: lastSeen !== undefined };
  }
  // #presence-status: สมาชิกที่เห็นสถานะได้ (เพื่อน · ไม่บล็อก · ทั้งสองฝั่งแสดง) → จุดเขียวที่แผงสมาชิก
  const seen = Object.fromEntries(await presenceOf(ctx, info.people.slice(0, 100).map((p) => p.id)).catch(() => new Map<string, number | null>()));
  // แท็บเล็ต ≥768: รายการแชท + ห้อง · คอม ≥1024: + แถบเมนูซ้าย · ≥1440: + แผงรายละเอียด (ใน ChatRoomClient)
  return (
    <div className="room-shell">
      <MainNav u={u} tab={info.kind === "channel" ? "servers" : "chats"} />
      <aside className="room-list">
        <ChatPane u={u} active={room} />
      </aside>
      <ChatRoomClient
        u={u}
        placeholder={t.messagePlaceholder}
        deletedText={t.deleted}
        sendText={t.send}
        me={me.id}
        info={info}
        back={info.kind === "channel" ? `/s/${info.serverId}` : "/home"}
        packs={packs}
        peer={peer}
        seen={seen}
        following={following}
        muted={muted}
        quick={quick}
        pinned={pinned}
        locale={locale}
      />
    </div>
  );
}
