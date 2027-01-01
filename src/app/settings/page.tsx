import { cookies } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { IconTile } from "@/components/IconTile";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { myProfileSettings } from "@/server/services/profile-settings";
import { asLook, asTheme, LOOK_COOKIE, THEME_COOKIE } from "@/lib/look";
import { LookCard } from "./LookCard";
import { ProfileForm } from "./ProfileForm";
import { SettingsNav } from "./SettingsNav";
import { TextSizeCard } from "./TextSizeCard";

export const dynamic = "force-dynamic";

/** ตั้งค่า (#esport-profile-2): โปรไฟล์อยู่บนสุด (รูป/ชื่อ/@username/แนะนำตัว/สถานะ/แบนเนอร์) แล้วตามด้วยหัวข้ออื่น */
export default async function SettingsPage() {
  const { u, t } = await getDict();
  const { ctx, me } = await requirePage("/settings");
  const s = await myProfileSettings(ctx);
  const jar = await cookies();
  return (
    <AppShell title={u.navSettings} tab="settings" isAdmin={me.is_app_admin}>
      <div className="settings-layout">
        <SettingsNav u={u} active="profile" rail />
        <div className="settings-body">
          <ProfileForm u={u} initial={s} displayNameLabel={t.displayName} />
          <LookCard u={u} theme={asTheme(jar.get(THEME_COOKIE)?.value)} look={asLook(jar.get(LOOK_COOKIE)?.value)} />
          <TextSizeCard u={u} />
          <h2 className="section-title settings-more">{u.navSettings}</h2>
          <div className="settings-more">
            <SettingsNav u={u} />
          </div>
          <nav className="settings-nav settings-extra" aria-label={u.guideLink}>
            <L href="/support" className="settings-link" data-testid="settings-support">
              <IconTile name="message-circle" tone="teal" /> <span className="grow">{u.sup.entry}</span>
            </L>
            <L href="/help" className="settings-link">
              <IconTile name="book-open" tone="green" /> <span className="grow">{u.guideLink}</span>
            </L>
            {me.is_app_admin && (
              <L href="/admin" className="settings-link">
                <IconTile name="shield" tone="violet" /> <span className="grow">{u.adminPanel}</span>
              </L>
            )}
            {me.is_app_admin && (
              <L href="/admin/support" className="settings-link">
                <IconTile name="message-circle" tone="violet" /> <span className="grow">{u.sup.adminUi.title}</span>
              </L>
            )}
          </nav>
        </div>
      </div>
    </AppShell>
  );
}
