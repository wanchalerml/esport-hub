import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { usageReport } from "@/server/services/directory";
import { reviewQueue } from "@/server/services/reports";
import { mediaReport } from "@/server/services/calls";
import { AdminClient } from "./AdminClient";
import { AdminSafety } from "./AdminSafety";
import { L } from "@/components/L";
import * as Safety from "@/server/services/safety-admin";
import { isSuperAdmin } from "@/server/safety/traffic";
import { clientErrorDaily } from "@/server/services/client-errors";

export const dynamic = "force-dynamic";

/** แอดมินระบบ: คิวรีวิวรายงาน + ตัวนับคำขอรายวัน (Workers Free 100k/วัน ใช้ร่วมกับ rrevx) */
export default async function AdminPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin");
  if (!me.is_app_admin) notFound();
  const [open, reviewing, usage, media, isSuper] = await Promise.all([reviewQueue(ctx, "open"), reviewQueue(ctx, "reviewing"), usageReport(ctx), mediaReport(ctx), isSuperAdmin(ctx)]);
  return (
    <AppShell solid title={u.navAdmin} tab="settings" isAdmin>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <L href="/admin/users" className="btn">{u.adminUsers.open}</L>
        <L href="/admin/reports" className="btn" data-testid="admin-reports-link">{u.adminReports.open}</L>
        <L href="/admin/support" className="btn">{u.sup.adminUi.title}</L>
        <L href="/admin/stt-pairs" className="btn">{u.sttAdminTitle}</L>
        <L href="/admin/stt-rate" className="btn">{u.sttRateTitle}</L>
      </div>
      <AdminSafety
        u={u}
        feedback={(await Safety.feedbackQueue(ctx)) as never}
        errors={(await Safety.errorSummary(ctx)) as never}
        clientErrors={await clientErrorDaily(ctx)}
        lists={await Safety.safetyLists(ctx)}
        codes={(await Safety.listBetaCodes(ctx)) as never}
        waitlist={await Safety.waitlistSummary(ctx)}
        betaMode={ctx.env.BETA_MODE === "1"}
        isSuper={isSuper}
      />
      <p style={{ margin: "12px 0" }}>
        <L href="/admin/test-calls" className="btn" data-testid="admin-test-calls-link">{u.adminTestCalls.open}</L>
        {" "}
        <L href="/admin/data" className="btn" data-testid="admin-data-link">{u.adminData.open}</L>
        {isSuper && (
          <>
            {" "}
            <L href="/admin/reviewer" className="btn" data-testid="admin-reviewer-link">{u.adminReviewer.open}</L>
            {" "}
            <L href="/admin/fcm-devices" className="btn" data-testid="admin-fcm-devices-link">{u.adminFcmDevices.open}</L>
          </>
        )}
      </p>
      <AdminClient u={u} reports={[...reviewing, ...open]} usage={usage} media={media} />
    </AppShell>
  );
}
