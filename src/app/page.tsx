import { L as Link } from "@/components/L";
import { Header } from "@/components/Header";
import { Logo } from "@/components/Logo";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { isBeta } from "@/server/services/safety-admin";
import { SOURCE_URL } from "@/lib/source";

export const dynamic = "force-dynamic";

export default async function Landing() {
  const { t, u } = await getDict();
  // ลิงก์ Waitlist แสดงเฉพาะช่วงเบต้าปิด (#esport-signup-cap)
  const beta = isBeta((await pageCtx()).env);
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <Logo size={96} className="hero-logo" />
        <h1 style={{ margin: 0 }}>{t.appName}</h1>
        <p style={{ margin: 0, color: "var(--muted)" }}>{t.tagline}</p>
        <Link className="btn btn-primary" href="/login">{t.getStarted}</Link>
      </section>
      <p className="help" style={{ marginTop: 16, textAlign: "center" }}>
        <a href="/chat/terms">Terms</a> · <a href="/chat/privacy">Privacy</a> · <a href="/chat/guidelines">Guidelines</a> {beta && <> · <a href="/chat/waitlist">Waitlist</a></>} (draft) · <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{u.sourceCode}</a>
      </p>
    </main>
  );
}
