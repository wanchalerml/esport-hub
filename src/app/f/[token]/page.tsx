import { Avatar } from "@/components/Avatar";
import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { friendLinkInfo } from "@/server/services/friends";
import { AddFriendButton } from "./AddFriendButton";

export const dynamic = "force-dynamic";

/** เปิดลิงก์/QR เพื่อน (#esport-friends): โปรไฟล์ย่อ + ปุ่ม "เพิ่มเพื่อน" กดเดียว · ไม่ต้องล็อกอินก็ดูชื่อได้ */
export default async function FriendLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { u, t } = await getDict();
  const ctx = await pageCtx();
  const info = await friendLinkInfo(ctx, token).catch(() => null);
  const name = info ? (info.person.display_name ?? info.person.username ?? "?") : "";
  return (
    <main className="wrap">
      <Header />
      <section className="card stack" style={{ textAlign: "center" }}>
        {!info ? (
          <p className="err">{u.friendErrors.friend_link_invalid}</p>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <Avatar name={name} size={72} />
            </div>
            <h1 style={{ margin: 0, fontSize: 20 }}>{name}</h1>
            <p className="help" style={{ margin: 0 }}>
              @{info.person.username} · {u.linkInviteTitle}
            </p>
            {info.relation === "login" && (
              <L href={`/login?next=${encodeURIComponent(`/f/${token}`)}`} className="btn btn-primary">{u.loginToAdd}</L>
            )}
            {info.relation === "self" && <p className="help">{u.thisIsYou}</p>}
            {info.relation === "closed" && <p className="help">{u.friendErrors.friend_requests_closed}</p>}
            {info.relation === "blocked" && <p className="help">{u.friendErrors.friend_not_allowed}</p>}
            {(info.relation === "can_request" || info.relation === "pending_in" || info.relation === "friends" || info.relation === "pending_out") && (
              <AddFriendButton u={u} token={token} relation={info.relation} />
            )}
          </>
        )}
        <L href="/home" className="help">{t.appName}</L>
      </section>
    </main>
  );
}
