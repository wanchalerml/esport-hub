import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { UI } from "@/i18n/ui";
import { timelineOn } from "@/server/services/posts";
import type { Env } from "@/server/env";
import { Icon, type IconName } from "./Icon";
import { L } from "./L";
import { Logo } from "./Logo";
import { IncomingCall } from "./IncomingCall";
import { BadgeSync } from "./BadgeSync";
import { ChatsCount } from "./ChatsCount";
import { TabLink } from "./TabLink";

export type Tab = "chats" | "friends" | "timeline" | "settings" | null;

/** 4 ปุ่มของเมนูหลัก (#chat-simple) · ปิดไทม์ไลน์ฉุกเฉิน (TIMELINE_ENABLED) = ปุ่มหายไปด้วย ไม่พาไปหน้า 404 */
export async function navTabs(u: UI): Promise<{ key: Exclude<Tab, null>; href: string; label: string; icon: IconName }[]> {
  const env = (await getCloudflareContext({ async: true })).env as unknown as Env;
  return [
    { key: "chats", href: "/home", label: u.navChats, icon: "message-circle" },
    { key: "friends", href: "/friends", label: u.navFriends, icon: "users" },
    ...(timelineOn({ env }) ? [{ key: "timeline", href: "/timeline", label: u.timeline.title, icon: "newspaper" } as const] : []),
    { key: "settings", href: "/settings", label: u.navSettings, icon: "settings" },
  ];
}

/** เมนูหลัก (#esport-responsive): มือถือ/แท็บเล็ต = แถบล่าง · คอม ≥1024 = แถบซ้าย (CSS ล้วน ไม่มี JS) · แอดมินอยู่ในตั้งค่า */
export async function MainNav({ u, tab }: { u: UI; tab: Tab }) {
  const tabs = await navTabs(u);
  return (
    <>
    <IncomingCall u={u} />
    <BadgeSync />
    <nav className="tabbar" aria-label="main">
      <L href="/home" className="rail-logo" tabIndex={-1} aria-hidden>
        <Logo size={48} decorative />
      </L>
      {tabs.map((x) => (
        <TabLink key={x.key} href={x.href} className={`${x.key === tab ? "tab on" : "tab"} tab-${x.key}`} current={x.key === tab}>
          <Icon name={x.icon} size={22} />
          <span className="tab-label">{x.label}</span>
          {x.key === "chats" && <ChatsCount label={u.unreadMessages} />}
        </TabLink>
      ))}
    </nav>
    </>
  );
}
