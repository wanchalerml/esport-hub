import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import type { UI } from "@/i18n/ui";
import { SETTINGS_SECTIONS, type SettingsSection } from "./sections";

/** เมนูหัวข้อตั้งค่า: หน้า /settings (มือถือ) และแถบซ้ายในหน้าย่อย (คอม ≥1024) */
export function SettingsNav({ u, active, rail }: { u: UI; active?: SettingsSection; rail?: boolean }) {
  return (
    <nav className={rail ? "settings-nav rail" : "settings-nav"} aria-label={u.navSettings}>
      {SETTINGS_SECTIONS.filter((s) => rail || s.key !== "profile").map((s) => (
        <L key={s.key} href={`/settings/${s.key}`} className={s.key === active ? "settings-link on" : "settings-link"} aria-current={s.key === active ? "page" : undefined}>
          <Icon name={s.icon} size={20} />
          <span className="grow">{u[s.label]}</span>
          {!rail && <Icon name="arrow-left" size={18} className="chev" />}
        </L>
      ))}
    </nav>
  );
}
