import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { reviewerAdminStatus } from "@/server/auth/reviewer-login";
import { isSuperAdmin } from "@/server/safety/traffic";
import { ReviewerAdmin } from "./ReviewerAdmin";

export const dynamic = "force-dynamic";

/** #reviewer-login (Kelvin 02:22): super admin สุ่มรหัสผู้ตรวจ Play · แสดงครั้งเดียว + ปุ่มคัดลอก · เก็บแค่ hash */
export default async function AdminReviewerPage() {
  const { u } = await getDict();
  const { ctx } = await requirePage("/admin/reviewer");
  if (!(await isSuperAdmin(ctx))) notFound();
  const status = await reviewerAdminStatus(ctx);
  return (
    <AppShell solid title={u.adminReviewer.title} back="/admin" tab="settings" isAdmin>
      <ReviewerAdmin u={u} initial={status} />
    </AppShell>
  );
}
