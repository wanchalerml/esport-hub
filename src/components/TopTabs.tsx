import type { UI } from "@/i18n/ui";
import { Icon } from "./Icon";
import { navTabs, type Tab } from "./MainNav";
import { TabLink } from "./TabLink";

/** แท็บย่อยใต้หัว (โหมด Super Apps · #arena-nav-chat/#arena-top-chat): ชุดเดียวกับเมนูหลัก · เว็บปกติซ่อน (CSS) */
export async function TopTabs({ u, tab }: { u: UI; tab: Tab }) {
  return (
    <nav className="wa-toptabs" aria-label={u.chatSections} data-testid="wa-toptabs">
      {(await navTabs(u)).map((x) => (
        <TabLink key={x.key} href={x.href} className={x.key === tab ? "wa-toptab on" : "wa-toptab"} current={x.key === tab}>
          <Icon name={x.icon} size={18} />
          <span>{x.label}</span>
        </TabLink>
      ))}
    </nav>
  );
}
