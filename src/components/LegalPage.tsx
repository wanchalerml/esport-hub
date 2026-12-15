import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { legalLocale } from "@/i18n/dict";
import { getDict } from "@/i18n/server";
import { LEGAL, LEGAL_VERSION, type LegalDoc } from "@/legal/docs";

/** หน้ากฎหมาย (ร่าง) — ติดป้าย "ร่าง รอทนายตรวจ" ทุกหน้า · noindex (ห้ามเผยแพร่เป็นฉบับจริง) */
export async function LegalPage({ doc }: { doc: LegalDoc }) {
  const { locale, t, u } = await getDict();
  const legal = legalLocale(locale);
  const d = LEGAL[doc][legal];
  return (
    <main className="wrap">
      <Header />
      <p className="banner" role="note"><strong>{u.draftLegal}</strong> · {u.legalVersion} {LEGAL_VERSION}</p>
      {legal !== locale && t.legalFallbackNote && <p className="banner" role="note" lang={locale}>{t.legalFallbackNote}</p>}
      <article className="card stack" lang={legal}>
        <h1 style={{ margin: 0, fontSize: 22 }}>{d.title}</h1>
        {d.sections.map((s) => (
          <section key={s.h}>
            <h2 style={{ fontSize: 16, margin: "8px 0 4px" }}>{s.h}</h2>
            {s.p.map((p, i) => <p key={i} style={{ margin: "0 0 6px" }}>{p}</p>)}
          </section>
        ))}
      </article>
      <p className="help" style={{ marginTop: 12 }}>
        <L href="/privacy">{u.privacy}</L> · <L href="/terms">{u.terms}</L> · <L href="/guidelines">{u.guidelines}</L> · <L href="/account/delete">{u.acctDelTitle}</L>
      </p>
    </main>
  );
}
