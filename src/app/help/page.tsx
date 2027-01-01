import { Header } from "@/components/Header";
import { SOURCE_URL } from "@/lib/source";
import { L } from "@/components/L";
import { Logo } from "@/components/Logo";
import { Icon } from "@/components/Icon";
import { GUIDE_ICON_LABEL, guidePlain, splitGuide } from "@/guide/icons";
import { getDict } from "@/i18n/server";
import { GUIDE_TOPICS, guideImage } from "@/guide/topics";
import { loadGuide } from "@/guide/text";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** คู่มือการใช้งาน (#esport-guide) — อ่านได้โดยไม่ต้องล็อกอิน · รูปหน้าจอจากข้อมูลตัวอย่าง */
export default async function HelpPage() {
  const { locale, u } = await getDict();
  const g = await loadGuide(locale);
  return (
    <main className="wrap guide">
      <Header />
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Logo size={48} />
        <h1 style={{ fontSize: ts(22), margin: 0 }}>{g.title}</h1>
      </div>
      <p className="help" style={{ marginTop: 0 }}>{g.intro}</p>
      <nav className="card" aria-label={g.toc}>
        <strong>{g.toc}</strong>
        <ol className="guide-toc">
          {GUIDE_TOPICS.map((t) => (
            <li key={t.id}>
              <a href={`#${t.id}`}>{g.topics[t.id].title}</a>
            </li>
          ))}
        </ol>
      </nav>
      {GUIDE_TOPICS.map((t) => (
        <section key={t.id} id={t.id} className="card stack guide-topic">
          <h2>{g.topics[t.id].title}</h2>
          <ol className="guide-steps">
            {g.topics[t.id].steps.map((s, i) => (
              <li key={i}>
                <p>
                  {splitGuide(s).map((p, k) =>
                    typeof p === "string" ? (
                      p
                    ) : (
                      <span key={k} className="guide-icon" role="img" aria-label={u[GUIDE_ICON_LABEL[p.token]]} title={u[GUIDE_ICON_LABEL[p.token]]}>
                        <Icon name={p.icon} size={16} />
                      </span>
                    ),
                  )}
                </p>
                <img src={guideImage(locale, t.id, i + 1)} alt={guidePlain(s, u)} width={384} height={830} loading="lazy" />
              </li>
            ))}
          </ol>
        </section>
      ))}
      <p>
        <L href="/support" className="btn">{u.sup.entry}</L>
      </p>
      <p className="help">
        {/* เครดิตหุ่น (CC BY-SA 4.0 · อ้างถึงตามจริง "based on KOOLAB" ตาม TRADEMARKS.md · ไม่ใช้โลโก้) */}
        <a href="https://github.com/wanchalerml/kool-robot-open" target="_blank" rel="noopener noreferrer">{u.sup.credit}</a>
      </p>
      <p className="help">
        {g.legalNote} <L href="/privacy">{u.privacy}</L> · <L href="/terms">{u.terms}</L> · <L href="/guidelines">{u.guidelines}</L> · <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{u.sourceCode}</a>
      </p>
    </main>
  );
}
