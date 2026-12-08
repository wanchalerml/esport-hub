import { Avatar } from "@/components/Avatar";
import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { AgeConfirmLine } from "@/components/AgeConfirmLine";
import { cookies } from "next/headers";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { friendLinkInfo } from "@/server/services/friends";
import { AddFriendButton, INVITE_COOKIE } from "./AddFriendButton";

export const dynamic = "force-dynamic";

/**
 * เปิดลิงก์/QR เพื่อน (#esport-friends): โปรไฟล์ย่อ + ปุ่ม "ตอบรับ" กดเดียว · ไม่ต้องล็อกอินก็ดูชื่อได้
 * #arena-invite-autofriend: ยังไม่ล็อกอิน → กดตอบรับ (จำไว้ในคุกกี้ของเราเอง) → login/สมัคร/onboarding (next กลับมาที่นี่)
 * → กลับมาแล้วตอบรับให้เองครั้งเดียว = เป็นเพื่อน + เปิดแชท · ลิงก์ที่คนอื่นส่งมาเฉย ๆ ไม่ทำให้เป็นเพื่อนเอง (ต้องกดบนหน้านี้)
 */
export default async function FriendLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { u, t } = await getDict();
  const ctx = await pageCtx();
  const info = await friendLinkInfo(ctx, token).catch(() => null);
  const accepted = (await cookies()).get(INVITE_COOKIE)?.value === token; // กดตอบรับไว้ก่อนล็อกอิน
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
              <>
                <AddFriendButton u={u} token={token} relation="login" />
                <p className="help" style={{ margin: 0 }}>{u.acceptInviteHint}</p>
                <AgeConfirmLine u={u} />
              </>
            )}
            {info.relation === "self" && <p className="help">{u.thisIsYou}</p>}
            {info.relation === "closed" && <p className="help">{u.friendErrors.friend_requests_closed}</p>}
            {info.relation === "blocked" && <p className="help">{u.friendErrors.friend_not_allowed}</p>}
            {(info.relation === "can_request" || info.relation === "pending_in" || info.relation === "friends" || info.relation === "pending_out") && (
              <AddFriendButton u={u} token={token} relation={info.relation} auto={accepted} />
            )}
          </>
        )}
        <L href="/home" className="help">{t.appName}</L>
      </section>
    </main>
  );
}
