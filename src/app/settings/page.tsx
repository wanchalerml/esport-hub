import { AppShell } from "@/components/AppShell";
import { Icon } from "@/components/Icon";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { SettingsNav } from "./SettingsNav";

export const dynamic = "force-dynamic";

/** ตั้งค่า (#esport-profile): รายการหัวข้อ · กดเข้าไปทีละหน้า /settings/<หัวข้อ> */
export default async function SettingsPage() {
  const { u } = await getDict();
  const { me } = await requirePage("/settings");
  return (
    <AppShell title={u.navSettings} tab="settings" isAdmin={me.is_app_admin}>
      <SettingsNav u={u} />
      <L href="/help" className="btn" style={{ marginTop: 12 }}>
        <Icon name="book-open" size={20} /> {u.guideLink}
      </L>
      {me.is_app_admin && (
        <L href="/admin" className="btn" style={{ marginTop: 12 }}>
          <Icon name="shield" size={20} /> {u.adminPanel}
        </L>
      )}
    </AppShell>
  );
}
