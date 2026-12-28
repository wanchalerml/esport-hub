import type { UI } from "@/i18n/ui";
import { Icon, type IconName } from "./Icon";
import { L } from "./L";
import { Logo } from "./Logo";
import { IncomingCall } from "./IncomingCall";
import { BadgeSync } from "./BadgeSync";
import { ChatsCount } from "./ChatsCount";
import { TabLink } from "./TabLink";

export type Tab = "chats" | "friends" | "servers" | "games" | "settings" | null;

/**
 * เมนูหลัก (#esport-responsive): มือถือ/แท็บเล็ต = แถบล่าง · คอม ≥1024 = แถบซ้าย (CSS ล้วน ไม่มี JS)
 * 5 ปุ่มแบบ WhatsApp (#esport-friends) · Discover อยู่ในหน้าเซิร์ฟเวอร์ · แอดมินอยู่ในตั้งค่า
 */
export function MainNav({ u, tab }: { u: UI; tab: Tab }) {
  const tabs: { key: Exclude<Tab, null>; href: string; label: string; icon: IconName }[] = [
    { key: "chats", href: "/home", label: u.navChats, icon: "message-circle" },
    { key: "friends", href: "/friends", label: u.navFriends, icon: "users" },
    { key: "servers", href: "/servers", label: u.navServers, icon: "house" },
    { key: "games", href: "/games", label: u.navGames, icon: "gamepad-2" },
    { key: "settings", href: "/settings", label: u.navSettings, icon: "settings" },
  ];
  return (
    <>
    <IncomingCall u={u} />
    <BadgeSync />
    <nav className="tabbar" aria-label="main">
      <L href="/home" className="rail-logo" tabIndex={-1} aria-hidden>
        <Logo size={40} decorative />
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
