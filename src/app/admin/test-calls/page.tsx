import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { PERMS, testCallSummary } from "@/server/services/test-call-results";

export const dynamic = "force-dynamic";

/** แอดมิน (#call-push-fcm เพิ่ม 2): ผลทดสอบสายเข้าตามรุ่นเครื่อง/Android — ทดสอบกี่ครั้ง · ดังกี่ % · สิทธิ์ที่ไม่ผ่านบ่อยสุด · เวลาถึงเครื่องเฉลี่ย */
export default async function AdminTestCallsPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/test-calls");
  if (!me.is_app_admin) notFound();
  const t = u.adminTestCalls;
  const rows = await testCallSummary(ctx);
  const sec = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);
  return (
    <AppShell solid title={t.title} back="/admin" tab="settings" isAdmin wide>
      <section className="card stack" data-testid="admin-test-calls">
        <p className="help" style={{ margin: 0 }}>{t.help}</p>
        {rows.length === 0 ? (
          <p className="help">{t.none}</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="client-errors-table">
              <thead>
                <tr>
                  <th>{t.model}</th>
                  <th>{t.android}</th>
                  <th style={{ textAlign: "right" }}>{t.tests}</th>
                  <th style={{ textAlign: "right" }}>{t.rang}</th>
                  <th>{t.failTop}</th>
                  <th style={{ textAlign: "right" }}>{t.latency}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.model}|${r.android}`} style={r.model === "*" ? { fontWeight: 600 } : undefined}>
                    <td>{r.model === "*" ? t.all : r.model}</td>
                    <td>{r.android === "*" ? "" : r.android}</td>
                    <td style={{ textAlign: "right" }}>{r.tests}</td>
                    <td style={{ textAlign: "right" }}>{r.rangPct === null ? "—" : `${r.rangPct}% (${r.answered})`}</td>
                    <td title={PERMS.map((k) => `${t.perms[k]} ${r.fails[k]}`).join(" · ")}>{r.topFail ? `${t.perms[r.topFail.perm]} (${r.topFail.n})` : "—"}</td>
                    <td style={{ textAlign: "right" }}>{sec(r.avgLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
