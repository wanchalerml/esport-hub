import { AppShell } from "@/components/AppShell";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listCatalog } from "@/server/services/games";
import { myProfileSettings } from "@/server/services/profile-settings";
import { ProfileForm } from "./ProfileForm";
import { SettingsNav } from "./SettingsNav";

export const dynamic = "force-dynamic";

/** ตั้งค่า (#esport-profile-2): โปรไฟล์อยู่บนสุด (รูป/ชื่อ/@username/แนะนำตัว/สถานะ/แบนเนอร์/ไอดีเกม) แล้วตามด้วยหัวข้ออื่น */
export default async function SettingsPage() {
  const { u, t } = await getDict();
  const { ctx, me } = await requirePage("/settings");
  const [s, catalog] = await Promise.all([myProfileSettings(ctx), listCatalog(ctx)]);
  return (
    <AppShell title={u.navSettings} tab="settings" isAdmin={me.is_app_admin}>
      <div className="settings-layout">
        <SettingsNav u={u} active="profile" rail />
        <div className="settings-body">
          <ProfileForm u={u} initial={s} names={Object.fromEntries(catalog.map((g) => [g.id, g.name]))} displayNameLabel={t.displayName} />
          <h2 className="section-title settings-more">{u.navSettings}</h2>
          <div className="settings-more">
            <SettingsNav u={u} />
          </div>
          <L href="/support" className="btn" style={{ marginTop: 12 }} data-testid="settings-support">
            <Icon name="message-circle" size={20} /> {u.sup.entry}
          </L>
          <L href="/help" className="btn" style={{ marginTop: 12 }}>
            <Icon name="book-open" size={20} /> {u.guideLink}
          </L>
          {me.is_app_admin && (
            <L href="/admin" className="btn" style={{ marginTop: 12 }}>
              <Icon name="shield" size={20} /> {u.adminPanel}
            </L>
          )}
          {me.is_app_admin && (
            <L href="/admin/support" className="btn" style={{ marginTop: 12 }}>
              <Icon name="message-circle" size={20} /> {u.sup.adminUi.title}
            </L>
          )}
        </div>
      </div>
    </AppShell>
  );
}
