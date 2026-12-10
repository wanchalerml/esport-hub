import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { withBase } from "@/lib/base-path";
import { listUsers } from "@/server/services/admin-users";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const when = (ts: number) => fmt.format(new Date(ts));
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** #admin-user-list: บัญชีผู้ใช้ ใหม่สุดก่อน (แอดมินระบบเท่านั้น · ไม่ใช่แอดมิน = 404) */
export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/users");
  if (!me.is_app_admin) notFound();
  const sp = await searchParams;
  const q = one(sp.q);
  const from = one(sp.from);
  const to = one(sp.to);
  const list = await listUsers(ctx, { q, from, to, page: Number(one(sp.p)) || 1 });
  const t = u.adminUsers;
  const langName = (l: string | null) => (l ? (u.langNames as Record<string, string>)[l.split("-")[0]] ?? l : "—");
  const href = (p: number) => `/admin/users?${new URLSearchParams({ ...(q && { q }), ...(from && { from }), ...(to && { to }), p: String(p) })}`;
  const cards: [string, number][] = [[t.total, list.stats.total], [t.today, list.stats.today], [t.week, list.stats.week], [t.activeToday, list.stats.activeToday]];
  return (
    <AppShell title={t.title} tab="settings" isAdmin>
      <section className="admin-user-stats">
        {cards.map(([label, n]) => (
          <div key={label} className="card admin-user-stat">
            <strong>{n.toLocaleString()}</strong>
            <span className="help">{label}</span>
          </div>
        ))}
      </section>
      <form method="get" action={withBase("/admin/users")} className="card admin-user-filter">
        <input type="search" name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} />
        <label>{t.from}<input type="date" name="from" defaultValue={from} /></label>
        <label>{t.to}<input type="date" name="to" defaultValue={to} /></label>
        <button className="btn btn-primary" type="submit">{t.apply}</button>
        {(q || from || to) && <L href="/admin/users" className="btn btn-ghost">{t.clear}</L>}
      </form>
      <p className="help">{t.matched.replace("{n}", list.matched.toLocaleString())} · {t.timeNote}</p>
      {list.rows.length === 0 ? (
        <p className="help">{t.empty}</p>
      ) : (
        <ul className="card admin-user-list">
          {list.rows.map((r) => (
            <li key={r.id} className="admin-user">
              <Avatar name={r.display_name ?? r.username} size={40} src={r.avatar_url} />
              <div className="admin-user-main">
                <div className="admin-user-name">
                  <strong>{r.display_name ?? "—"}</strong>
                  {r.username && <span className="help">@{r.username}</span>}
                  {r.age === "teen" && <span className="badge badge-teen">{t.teen}</span>}
                  {r.age === "unknown" && <span className="badge">{t.ageUnknown}</span>}
                </div>
                <dl className="admin-user-meta">
                  <div><dt>{t.firstJoin}</dt><dd>{when(r.created_at)}</dd></div>
                  <div><dt>{t.lastActive}</dt><dd>{r.last_active ? when(r.last_active) : t.never}</dd></div>
                  <div><dt>{t.lang}</dt><dd>{langName(r.ui_locale)}</dd></div>
                  <div><dt>{t.method[r.method]}</dt><dd>{r.email ?? "—"}</dd></div>
                </dl>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.pages > 1 && (
        <nav className="admin-user-pager">
          {list.page > 1 ? <L href={href(list.page - 1)} className="btn btn-ghost">{t.prev}</L> : <span />}
          <span className="help">{t.page.replace("{p}", String(list.page)).replace("{n}", String(list.pages))}</span>
          {list.page < list.pages ? <L href={href(list.page + 1)} className="btn btn-ghost">{t.next}</L> : <span />}
        </nav>
      )}
    </AppShell>
  );
}
