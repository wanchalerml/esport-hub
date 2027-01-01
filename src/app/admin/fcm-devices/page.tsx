import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { fcmDevicesForAdmin, PERM_ORDER } from "@/server/services/fcm-devices";
import { isSuperAdmin } from "@/server/safety/traffic";
import { FcmDryRun } from "./FcmDryRun";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** #perm-state-report: super admin ดูเครื่อง Android + สิทธิ์ 4 ข้อของบัญชีหนึ่ง (ไม่แสดง token FCM) */
export default async function AdminFcmDevicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { u } = await getDict();
  const { ctx } = await requirePage("/admin/fcm-devices");
  if (!(await isSuperAdmin(ctx))) notFound();
  const t = u.adminFcmDevices;
  const q = one((await searchParams).user);
  const res = q ? await fcmDevicesForAdmin(ctx, q) : null;
  const cell = (v: boolean | null) => (v === null ? t.unknown : v ? "✅" : "❌");
  return (
    <AppShell solid title={t.title} back="/admin" tab="settings" isAdmin wide>
      <section className="card stack" data-testid="admin-fcm-devices">
        <p className="help" style={{ margin: 0 }}>{t.help}</p>
        <FcmDryRun t={t} />
        <form method="get" className="row" style={{ gap: 8 }}>
          <input name="user" defaultValue={q} placeholder={t.userPh} aria-label={t.userPh} data-testid="admin-fcm-user" />
          <button type="submit" className="btn">{t.search}</button>
        </form>
        {q && !res && <p className="help" role="status" data-testid="admin-fcm-notfound">{t.notFound}</p>}
        {res && (
          <>
            <p style={{ margin: 0 }}><b>{res.user.name ?? res.user.id}</b></p>
            {res.devices.length === 0 ? (
              <p className="help" data-testid="admin-fcm-none">{t.noDevices}</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="client-errors-table">
                  <thead>
                    <tr>
                      <th>{t.model}</th>
                      <th>SDK</th>
                      <th>{t.appVer}</th>
                      {PERM_ORDER.map((k) => (
                        <th key={k}>{t.perms[k]}</th>
                      ))}
                      <th>{t.permsAt}</th>
                      <th>{t.lastOk}</th>
                      <th>{t.apkProject}</th>
                      <th>{t.summary}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {res.devices.map((d, i) => (
                      <tr key={i} data-testid="admin-fcm-device">
                        <td>{d.model ?? "—"}</td>
                        <td>{d.sdk ?? "—"}</td>
                        <td>{d.ver ?? "—"}</td>
                        {PERM_ORDER.map((k) => (
                          <td key={k}>{cell(d.perms[k])}</td>
                        ))}
                        <td>{d.permsAt === null ? "—" : fmt.format(new Date(d.permsAt))}{d.stale && d.permsAt !== null ? ` (${t.stale})` : ""}</td>
                        <td data-testid="admin-fcm-lastok">{d.lastOkAt === null ? "—" : fmt.format(new Date(d.lastOkAt))}</td>
                        <td data-testid="admin-fcm-apk-project">{d.apkProject ?? t.apkOld}</td>
                        <td data-testid="admin-fcm-summary">
                          {d.blocked.length ? `${t.mayNotRing} ${d.blocked.map((k) => t.perms[k]).join(" > ")}` : d.stale ? t.unknownAll : t.allOk}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </AppShell>
  );
}
