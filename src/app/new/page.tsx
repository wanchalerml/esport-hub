import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listFriends } from "@/server/services/friends";
import { OpenDm } from "./OpenDm";
import { IconTile } from "@/components/IconTile";

export const dynamic = "force-dynamic";

/** แชทใหม่แบบ WhatsApp (#esport-group-chat): กลุ่มใหม่ · เพิ่มเพื่อน · รายชื่อเพื่อน */
export default async function NewChatPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/new");
  const friends = await listFriends(ctx);
  return (
    <AppShell title={u.newChatTitle} back="/home" tab="chats" isAdmin={me.is_app_admin}>
      {/* โหมด Super Apps (#arena-phone-verify-ค): QR/ลิงก์เพื่อนเด่นสุด + ค้น @username · เว็บเดิมซ่อน (CSS) */}
      <section className="chatlist wa-only wa-newchat" data-testid="wa-newchat">
        <L href="/friends/add?do=scan" className="chatrow wa-big" data-testid="wa-scan">
          <IconTile name="scan-qr-code" tone="teal" />
          <strong className="grow">{u.scanQr}</strong>
        </L>
        <L href="/friends/add?do=qr" className="chatrow wa-big" data-testid="wa-myqr">
          <IconTile name="share" tone="blue" />
          <span className="grow"><strong>{u.myQr} · {u.shareLink}</strong><span className="help" style={{ display: "block", margin: 0 }}>{u.myQrHint}</span></span>
        </L>
        <L href="/friends/add?do=search" className="chatrow" data-testid="wa-search">
          <IconTile name="search" tone="green" />
          <span className="grow">{u.searchUsername}</span>
        </L>
      </section>
      <section className="chatlist">
        <L href="/new/group" className="chatrow">
          <IconTile name="users" tone="violet" />
          <strong className="grow">{u.newGroup}</strong>
        </L>
        <L href="/friends/add" className="chatrow wa-hide">
          <IconTile name="user-plus" tone="blue" />
          <strong className="grow">{u.addFriend}</strong>
        </L>
      </section>
      <p className="help" style={{ margin: "16px 0 4px" }}>{u.friendsList}</p>
      <section className="chatlist">
        {friends.length === 0 && <p className="help">{u.noFriends}</p>}
        {friends.map((f) => (
          <OpenDm key={f.id} userId={f.id} label={f.display_name ?? f.username ?? "?"}>
            <Avatar name={f.display_name ?? f.username} src={f.avatar_url} />
          </OpenDm>
        ))}
      </section>
    </AppShell>
  );
}
