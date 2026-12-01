import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { usageReport } from "@/server/services/directory";
import { reviewQueue } from "@/server/services/reports";
import { mediaReport } from "@/server/services/calls";
import { AdminClient } from "./AdminClient";

export const dynamic = "force-dynamic";

/** แอดมินระบบ: คิวรีวิวรายงาน + ตัวนับคำขอรายวัน (Workers Free 100k/วัน ใช้ร่วมกับ rrevx) */
export default async function AdminPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin");
  if (!me.is_app_admin) notFound();
  const [open, reviewing, usage, media] = await Promise.all([reviewQueue(ctx, "open"), reviewQueue(ctx, "reviewing"), usageReport(ctx), mediaReport(ctx)]);
  return (
    <AppShell title={u.navAdmin} tab="admin" isAdmin>
      <AdminClient u={u} reports={[...reviewing, ...open]} usage={usage} media={media} />
    </AppShell>
  );
}
