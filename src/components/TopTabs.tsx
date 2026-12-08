import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import type { Tab } from "./MainNav";
import { TabLink } from "./TabLink";

const TOP_TABS = ["chats", "friends", "settings"] as const;
export type TopTab = (typeof TOP_TABS)[number];
export const isTop = (t: Tab): t is TopTab => !!t && (TOP_TABS as readonly string[]).includes(t);
const TOP_HREF: Record<TopTab, string> = { chats: "/home", friends: "/friends", settings: "/settings" };
const TOP_ICON = { chats: "message-circle", friends: "users", settings: "settings" } as const;

/** แท็บย่อยใต้หัว (โหมด Super Apps · #arena-nav-chat/#arena-top-chat): แชท · เพื่อน · ตั้งค่า = ชื่อหน้า · เว็บปกติซ่อน (CSS) */
export function TopTabs({ u, tab }: { u: UI; tab: TopTab }) {
  return (
    <nav className="wa-toptabs" aria-label={u.chatSections} data-testid="wa-toptabs">
      {TOP_TABS.map((k) => (
        <TabLink key={k} href={TOP_HREF[k]} className={k === tab ? "wa-toptab on" : "wa-toptab"} current={k === tab}>
          <Icon name={TOP_ICON[k]} size={18} />
          <span>{k === "chats" ? u.navChats : k === "friends" ? u.navFriends : u.navSettings}</span>
        </TabLink>
      ))}
    </nav>
  );
}
