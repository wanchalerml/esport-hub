import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { AppError } from "@/server/errors";
import { guildState } from "@/server/services/guild";
import { GuildActions } from "./GuildActions";
import { LUMIVARA_ALT, lumivaraIcon } from "@/lib/game-art";

export const dynamic = "force-dynamic";

/**
 * ปุ่ม "คุยกับกิลด์บน Arena" ในเกม Lumivara พามาที่นี่ (สเปก: docs/lumivara-link.md)
 * /link/lumivara?guild=&name=&role=&exp=&sig=
 */
export default async function LumivaraLinkPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v !== undefined) as [string, string][]).toString();
  const { u } = await getDict();
  const { ctx, me } = await requirePage(`/link/lumivara?${qs}`);
  let st: Awaited<ReturnType<typeof guildState>> | null = null;
  let errCode: string | null = null;
  try {
    st = await guildState(ctx, sp);
  } catch (e) {
    errCode = e instanceof AppError ? e.code : "link_invalid";
  }
  return (
    <AppShell solid title={u.guildTitle} tab={null} isAdmin={me.is_app_admin}>
      <section className="card stack" style={{ textAlign: "center" }}>
        {!st ? (
          <p className="err">{errCode === "link_not_configured" ? u.guildNotConfigured : u.guildLinkBad}</p>
        ) : (
          <>
            <div><img src={lumivaraIcon(128)} alt={LUMIVARA_ALT} width={64} height={64} style={{ borderRadius: 14 }} /></div>
            <h2 style={{ margin: 0 }}>{st.link.name}</h2>
            <p className="help" style={{ margin: 0 }}>Lumivara · {st.link.role}</p>
            <GuildActions
              u={u}
              params={sp}
              serverId={st.serverId}
              isMember={st.isMember}
              canCreate={!st.serverId && st.link.role === "leader"}
            />
          </>
        )}
      </section>
    </AppShell>
  );
}
