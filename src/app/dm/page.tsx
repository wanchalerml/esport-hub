import { AppShell } from "@/components/AppShell";
import { Avatar } from "@/components/Avatar";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listContacts } from "@/server/services/directory";
import { listMyDms } from "@/server/services/dm";
import { NewDm } from "./NewDm";

export const dynamic = "force-dynamic";

export default async function DmPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/dm");
  const [dms, contacts] = await Promise.all([listMyDms(ctx), listContacts(ctx)]);
  const rows = dms.map((d) => {
    const people = (d.members ?? "").split(",").filter(Boolean).map((x) => {
      const [id, ...name] = x.split("|");
      return { id, name: name.join("|") };
    });
    const others = people.filter((p) => p.id !== me.id);
    return {
      id: d.id,
      title: d.name ?? (others.map((p) => p.name || "?").join(", ") || "DM"),
      group: d.is_group === 1,
      count: people.length,
      unread: (d.last_message_at ?? 0) > (d.last_read_at ?? 0),
    };
  });
  return (
    <AppShell title={u.navDm} tab="dm" isAdmin={me.is_app_admin}>
      <NewDm u={u} contacts={contacts} />
      <section className="card list" style={{ padding: "4px 16px", marginTop: 12 }}>
        {rows.length === 0 && <p className="help">{u.noDms}</p>}
        {rows.map((r) => (
          <L key={r.id} href={`/c/${encodeURIComponent(`dm:${r.id}`)}`} className="row">
            <Avatar name={r.title} />
            <span className="grow">
              {r.title}
              {r.group && <span className="help"> · {r.count}</span>}
            </span>
            {r.unread && <span className="dot" aria-label="unread" />}
          </L>
        ))}
      </section>
    </AppShell>
  );
}
