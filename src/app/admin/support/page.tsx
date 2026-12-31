import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { adminSupportOverview } from "@/server/services/support";
import { AdminSupport } from "./AdminSupport";

export const dynamic = "force-dynamic";

/** แอดมิน: กล่องเคสแชทแอดมิน AI · คลังความรู้ · คำถามที่ตอบไม่ได้ · ค่าใช้จ่ายเดือนนี้ · persona (#esport-ai-admin) */
export default async function AdminSupportPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/support");
  if (!me.is_app_admin) notFound();
  return (
    <AppShell solid title={u.sup.adminUi.title} back="/admin" tab="settings" isAdmin wide>
      <AdminSupport u={u} initial={JSON.parse(JSON.stringify(await adminSupportOverview(ctx)))} />
    </AppShell>
  );
}
