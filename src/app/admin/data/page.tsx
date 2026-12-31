import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { DATA_INVENTORY } from "@/server/data-inventory.gen";
import type { InventoryTable } from "@/server/data-inventory";

export const dynamic = "force-dynamic";

/** แอดมิน (#data-inventory · Kelvin ac5 15 ธ.ค. ไอเดีย 3): ข้อมูลที่เราเก็บ — สร้างจาก migrations · โครงสร้างอย่างเดียว ไม่อ่านข้อมูลผู้ใช้ */
export default async function AdminDataPage() {
  const { u } = await getDict();
  const { me } = await requirePage("/admin/data");
  if (!me.is_app_admin) notFound();
  const t = u.adminData;
  const withUser = DATA_INVENTORY.filter((x) => x.userCols.length);
  const others = DATA_INVENTORY.filter((x) => !x.userCols.length);
  const policy = (x: InventoryTable) =>
    !x.timeCols.length ? "—" : x.time ? `${x.time.mode === "exact" ? t.exact : t.thaiDay} · ${x.time.why}` : x.legacy ? t.legacy : "—";
  const table = (rows: InventoryTable[], testId: string) => (
    <div style={{ overflowX: "auto" }}>
      <table className="client-errors-table" data-testid={testId}>
        <thead>
          <tr>
            <th>{t.table}</th>
            <th>{t.who}</th>
            <th>{t.time}</th>
            <th>{t.policy}</th>
            <th>{t.file}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.name} title={x.columns.join(", ")}>
              <td><code>{x.name}</code></td>
              <td>{x.userCols.join(", ") || "—"}</td>
              <td>{x.timeCols.join(", ") || "—"}</td>
              <td>{policy(x)}</td>
              <td><code>{x.file.replace(/\.sql$/, "")}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <AppShell solid title={t.title} back="/admin" tab="settings" isAdmin wide>
      <section className="card stack" data-testid="admin-data">
        <p className="help" style={{ margin: 0 }}>{t.help}</p>
        <h3 style={{ margin: 0 }}>{t.onlyUser} ({withUser.length} {t.count})</h3>
        {table(withUser, "admin-data-user")}
        <details>
          <summary>{t.table} ({others.length} {t.count})</summary>
          {table(others, "admin-data-other")}
        </details>
      </section>
    </AppShell>
  );
}
