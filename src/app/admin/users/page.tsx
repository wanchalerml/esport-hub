import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { withBase } from "@/lib/base-path";
import { listUsers, SOURCE_KEYS } from "@/server/services/admin-users";
import { SignupChart } from "./SignupChart";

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
  const src = one(sp.src);
  const ip = one(sp.ip);
  const list = await listUsers(ctx, { q, from, to, source: src, ip, page: Number(one(sp.p)) || 1 });
  const t = u.adminUsers;
  const langName = (l: string | null) => (l ? (u.langNames as Record<string, string>)[l.split("-")[0]] ?? l : "—");
  const filters = { ...(q && { q }), ...(from && { from }), ...(to && { to }), ...(src && { src }), ...(ip && { ip }) };
  const href = (p: number) => `/admin/users?${new URLSearchParams({ ...filters, p: String(p) })}`;
  const srcHref = (k: string) => `/admin/users?${new URLSearchParams({ ...filters, src: k })}`;
  const cards: [string, number][] = [[t.total, list.stats.total], [t.today, list.stats.today], [t.week, list.stats.week], [t.activeToday, list.stats.activeToday]];
  return (
    <AppShell solid title={t.title} tab="settings" isAdmin>
      <L href="/admin/reports" className="btn" style={{ marginBottom: 12 }}>{u.adminReports.open}</L>
      <section className="admin-user-stats">
        {cards.map(([label, n]) => (
          <div key={label} className="card admin-user-stat">
            <strong>{n.toLocaleString()}</strong>
            <span className="help">{label}</span>
          </div>
        ))}
      </section>
      <SignupChart t={t} days={list.daily} />
      <nav className="admin-src-legend" aria-label={t.source}>
        {SOURCE_KEYS.map((k) => (
          <L key={k} href={srcHref(k)} className={`admin-src${src === k ? " on" : ""}`} aria-current={src === k ? "true" : undefined}>
            <i className={`src-dot src-${k}`} aria-hidden />
            <span>{t.sources[k]}</span>
            <span className="help">{t.sourceCounts.replace("{a}", String(list.bySource[k].d7)).replace("{b}", String(list.bySource[k].d30))}</span>
          </L>
        ))}
      </nav>
      <form method="get" action={withBase("/admin/users")} className="card admin-user-filter">
        <input type="search" name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} />
        <label>{t.from}<input type="date" name="from" defaultValue={from} /></label>
        <label>{t.to}<input type="date" name="to" defaultValue={to} /></label>
        <label>
          {t.source}
          <select name="src" defaultValue={src}>
            <option value="">{t.allSources}</option>
            {SOURCE_KEYS.map((k) => <option key={k} value={k}>{t.sources[k]}</option>)}
          </select>
        </label>
        {ip && <input type="hidden" name="ip" value={ip} />}
        <button className="btn btn-primary" type="submit">{t.apply}</button>
        {(q || from || to || src || ip) && <L href="/admin/users" className="btn btn-ghost">{t.clear}</L>}
      </form>
      {ip && <p className="help">{t.ipFilter.replace("{ip}", ip)}</p>}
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
                  <div className="admin-user-src">
                    <dt>{t.cameFrom}</dt>
                    <dd>
                      <i className={`src-dot src-${r.source}`} aria-hidden /> {t.sources[r.source]}
                      {r.inviter && <span className="help"> · {t.invitedBy.replace("{name}", r.inviter)}</span>}
                      {r.ref && <span className="help"> · ref {r.ref}</span>}
                    </dd>
                  </div>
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
