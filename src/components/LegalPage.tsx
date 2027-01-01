import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { legalLocale } from "@/i18n/dict";
import { getDict } from "@/i18n/server";
import { LEGAL, LEGAL_VERSION, type LegalDoc } from "@/legal/docs";
import { ts } from "@/lib/text-size";

/** หน้ากฎหมาย — แถบบน = เวอร์ชัน + วันที่ปรับปรุง (#legal-label-off: ไม่มีป้ายร่าง · ทนายยังไม่ตรวจ ห้ามเขียนว่าตรวจแล้ว) · noindex (robots ใน layout.tsx) */
export async function LegalPage({ doc }: { doc: LegalDoc }) {
  const { locale, t, u } = await getDict();
  const legal = legalLocale(locale);
  const d = LEGAL[doc][legal];
  const updated = new Date(LEGAL_VERSION.slice(0, 10)).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return (
    <main className="wrap">
      <Header />
      <p className="banner" role="note">{u.legalVersion} {LEGAL_VERSION} · {u.legalUpdated} {updated}</p>
      {legal !== locale && t.legalFallbackNote && <p className="banner" role="note" lang={locale}>{t.legalFallbackNote}</p>}
      <article className="card stack" lang={legal}>
        <h1 style={{ margin: 0, fontSize: ts(22) }}>{d.title}</h1>
        {d.sections.map((s) => (
          <section key={s.h}>
            <h2 style={{ fontSize: ts(16), margin: "8px 0 4px" }}>{s.h}</h2>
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
