import { Avatar } from "@/components/Avatar";
import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { AgeConfirmLine } from "@/components/AgeConfirmLine";
import { headers } from "next/headers";
import { getDict } from "@/i18n/server";
import { APP_NAME } from "@/lib/logo";
import { pageCtx } from "@/lib/page-ctx";
import { friendLinkInfo } from "@/server/services/friends";
import { AddFriendButton, ShareOwnLink } from "./AddFriendButton";
import { InviteOpenOutside } from "./InviteOpenOutside";
import { friendLinkOrigin, friendLinkUrl } from "@/lib/friend-link";
import { iconUrl } from "@/lib/icon-version";
import type { Metadata } from "next";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/**
 * #invite-to-superapp: ตัวอย่างลิงก์ตอนแชร์ (OG) = Arena · URL ของลิงก์ = โดเมน Super Apps (FRIEND_LINK_ORIGIN)
 * ชื่อคนชวนแสดงแบบเดียวกับที่หน้านี้แสดงทุกคนที่มีลิงก์อยู่แล้ว (ไม่มีข้อมูลอายุ/วันเกิด)
 */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const { u } = await getDict();
  const ctx = await pageCtx();
  const info = await friendLinkInfo(ctx, token).catch(() => null);
  const h = await headers();
  const origin = friendLinkOrigin(ctx.env, ctx.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`);
  const name = info ? (info.person.display_name ?? info.person.username ?? "") : "";
  const title = name ? u.inviteOg.title.replace("{name}", name) : APP_NAME;
  const image = new URL(iconUrl("/chat/icons/og.png"), origin).href;
  return {
    title,
    description: u.inviteOg.desc,
    openGraph: { type: "website", siteName: APP_NAME, title, description: u.inviteOg.desc, url: friendLinkUrl(origin, token), images: [{ url: image, width: 1200, height: 630, alt: APP_NAME }] },
    twitter: { card: "summary_large_image", title, description: u.inviteOg.desc, images: [image] },
  };
}

/**
 * เปิดลิงก์/QR เพื่อน (#esport-friends · #arena-invite-autofriend · #invite-to-chat Kelvin 9 ธ.ค.):
 * ยังไม่ล็อกอิน → login/สมัคร/onboarding (next กลับมาที่นี่) · ล็อกอินแล้ว → เป็นเพื่อนทันที → ห้อง DM (ไม่มีหน้ายืนยัน)
 * เป็นเพื่อนอยู่แล้ว → ห้อง DM เดิม · ลิงก์ตัวเอง → แชร์ลิงก์ + ไปหน้าแชท · ลิงก์ใช้ไม่ได้/ปิดรับ/บล็อก → ข้อความ + ไปหน้าแชท
 * การเป็นเพื่อนเกิดจาก POST (CSRF) ที่หน้านี้ส่งเองเท่านั้น — รูป/ลิงก์จากเว็บอื่นทำให้เป็นเพื่อนเองไม่ได้
 */
export default async function FriendLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { u } = await getDict();
  const ctx = await pageCtx();
  const info = await friendLinkInfo(ctx, token).catch(() => null);
  const h = await headers();
  const origin = ctx.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const goChats = (
    <L href="/home" className="btn" data-testid="invite-go-chats">
      {u.goChats}
    </L>
  );
  const name = info ? (info.person.display_name ?? info.person.username ?? "?") : "";
  return (
    <main className="wrap">
      <Header />
      <section className="card stack" style={{ textAlign: "center" }}>
        {info && info.relation !== "self" && <InviteOpenOutside l={u.openOutside} />}
        {!info ? (
          <>
            <p className="err" data-testid="invite-invalid">{u.friendErrors.friend_link_invalid}</p>
            {goChats}
          </>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <Avatar name={name} size={72} />
            </div>
            <h1 style={{ margin: 0, fontSize: ts(20) }}>{name}</h1>
            <p className="help" style={{ margin: 0 }}>
              @{info.person.username} · {info.relation === "self" ? u.thisIsYou : u.linkInviteTitle}
            </p>
            {info.relation === "self" && (
              <>
                <ShareOwnLink u={u} url={friendLinkUrl(friendLinkOrigin(ctx.env, origin), token)} />
                {goChats}
              </>
            )}
            {(info.relation === "closed" || info.relation === "blocked") && (
              <>
                <p className="help">{info.relation === "closed" ? u.friendErrors.friend_requests_closed : u.friendErrors.friend_not_allowed}</p>
                {goChats}
              </>
            )}
            {["login", "can_request", "pending_in", "friends", "pending_out"].includes(info.relation) && (
              <AddFriendButton u={u} token={token} relation={info.relation} />
            )}
            {info.relation === "login" && <AgeConfirmLine u={u} />}
          </>
        )}
      </section>
    </main>
  );
}
