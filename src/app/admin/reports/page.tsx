import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listReports, REPORT_STATES } from "@/server/services/admin-reports";
import { ReportState } from "./ReportState";
import { ReportReply } from "./ReportReply";
import { ReportGroup } from "./ReportGroup";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const when = (ts: number) => fmt.format(new Date(ts));
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** #admin-reports (superapp-78): เรื่องแจ้งปัญหา ใหม่/กำลังดู ก่อน · แอดมินระบบเท่านั้น (ไม่ใช่แอดมิน = 404) */
export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/reports");
  if (!me.is_app_admin) notFound();
  const sp = await searchParams;
  const list = await listReports(ctx, { state: one(sp.s), page: Number(one(sp.p)) || 1 });
  const t = u.adminReports;
  const rr = u.reportReply;
  const srcName = (k: string) => (u.adminUsers.sources as Record<string, string>)[k] ?? k;
  const href = (p: number) => `/admin/reports?${new URLSearchParams({ ...(list.state && { s: list.state }), p: String(p) })}`;
  const total = list.counts.new + list.counts.reviewing + list.counts.fixed;
  return (
    <AppShell title={t.title} tab="settings" isAdmin>
      <nav className="report-tabs" aria-label={t.setState}>
        <L href="/admin/reports" className={`chip${list.state ? "" : " on"}`} aria-current={list.state ? undefined : "page"}>{t.all} {total}</L>
        {REPORT_STATES.map((s) => (
          <L key={s} href={`/admin/reports?s=${s}`} className={`chip state-${s}${list.state === s ? " on" : ""}`} aria-current={list.state === s ? "page" : undefined} data-testid={`tab-${s}`}>
            {t.states[s]} {list.counts[s]}
          </L>
        ))}
      </nav>
      <p className="help">{t.timeNote}</p>
      {list.rows.length === 0 ? (
        <p className="help">{t.empty}</p>
      ) : (
        <ul className="card admin-report-list">
          {list.rows.map((r) => (
            <li key={r.id} className={`admin-report state-${r.state}`} data-testid="admin-report" data-id={r.id}>
              <div className="admin-report-head">
                <time className="help">{when(r.created_at)}</time>
                <code className="help admin-report-ref" title={rr.refHint} data-testid="report-ref">#{r.id.slice(0, 8)}</code>
                {r.group.people > 1 && <span className="badge report-people" data-testid="report-people">{t.people.replace("{n}", String(r.group.people))}</span>}
                {r.group.devQueue && <span className="badge report-devq" title={t.devQueueHint} data-testid="report-devq">{t.devQueue}</span>}
                <span className={`badge state-${r.state}`}>{t.states[r.state]}</span>
              </div>
              <p className="admin-report-msg">{r.message}</p>
              {r.images > 0 && (
                <div className="feedback-images" aria-label={t.images}>
                  {Array.from({ length: r.images }, (_, i) => (
                    <a key={i} href={`/chat/api/admin/feedback/${r.id}/images/${i + 1}`} target="_blank" rel="noopener noreferrer">
                      <img src={`/chat/api/admin/feedback/${r.id}/images/${i + 1}`} alt={`${t.images} ${i + 1}`} loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
              <dl className="admin-user-meta">
                <div className="admin-report-who">
                  <dt>{t.reporter}</dt>
                  <dd>
                    {r.reporter ? (
                      <>
                        <Avatar name={r.reporter.display_name ?? r.reporter.username} size={24} src={r.reporter.avatar_url} />{" "}
                        <strong>{r.reporter.display_name ?? "—"}</strong>
                        {r.reporter.username && <span className="help"> @{r.reporter.username}</span>}
                      </>
                    ) : (
                      <span className="help">{t.deleted}</span>
                    )}
                  </dd>
                </div>
                {r.reporter?.first_seen && <div><dt>{t.firstSeen}</dt><dd>{when(r.reporter.first_seen)}</dd></div>}
                {r.reporter && (
                  <div className="admin-user-src">
                    <dt>{t.cameFrom}</dt>
                    <dd><i className={`src-dot src-${r.reporter.source}`} aria-hidden /> {srcName(r.reporter.source)}</dd>
                  </div>
                )}
                <div><dt>{t.device}</dt><dd>{[r.browser, r.os, r.app_version && `v${r.app_version}`].filter(Boolean).join(" · ") || "—"}</dd></div>
                {r.page && <div><dt>{t.page}</dt><dd>{r.page}</dd></div>}
                {r.recent_errors.length > 0 && <div><dt>{t.errors}</dt><dd>{r.recent_errors.map((e) => `${e.area}:${e.code}`).join(" · ")}</dd></div>}
              </dl>
              {(r.replied_at || r.fixed_deploy || r.outcome || r.reopened_at) && (
                <p className="help admin-report-flow" data-testid="report-flow">
                  {[r.replied_at && rr.repliedAt.replace("{t}", when(r.replied_at)), r.fixed_deploy && rr.deployFixed.replace("{ref}", r.fixed_deploy), r.outcome && rr.outcomes[r.outcome], r.reopened_at && rr.reopened.replace("{t}", when(r.reopened_at))].filter(Boolean).join(" · ")}
                </p>
              )}
              {r.followups.length > 0 && (
                <div className="admin-report-followups" data-testid="report-followups">
                  <strong className="help">{rr.followups}</strong>
                  {r.followups.map((f) => (
                    <div key={f.id} className="admin-report-followup">
                      <time className="help">{when(f.created_at)}</time>
                      {f.note && <p className="admin-report-msg">{f.note}</p>}
                      {f.images > 0 && (
                        <div className="feedback-images">
                          {Array.from({ length: f.images }, (_, i) => (
                            <a key={i} href={`/chat/api/admin/report-followups/${f.id}/images/${i + 1}`} target="_blank" rel="noopener noreferrer">
                              <img src={`/chat/api/admin/report-followups/${f.id}/images/${i + 1}`} alt={`${t.images} ${i + 1}`} loading="lazy" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <ReportGroup t={t} id={r.id} members={r.group.members.map((m) => ({ ...m, when: when(m.created_at) }))} />
              <ReportState t={t} id={r.id} state={r.state} />
              <ReportReply t={rr} id={r.id} disabled={!r.reporter && r.group.people <= 1} />
            </li>
          ))}
        </ul>
      )}
      {list.pages > 1 && (
        <nav className="admin-user-pager">
          {list.page > 1 ? <L href={href(list.page - 1)} className="btn btn-ghost">{t.prev}</L> : <span />}
          <span className="help">{t.pager.replace("{p}", String(list.page)).replace("{n}", String(list.pages))}</span>
          {list.page < list.pages ? <L href={href(list.page + 1)} className="btn btn-ghost">{t.next}</L> : <span />}
        </nav>
      )}
    </AppShell>
  );
}
