import { L as Link } from "@/components/L";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";

export default async function Landing() {
  const { t } = await getDict();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{t.appName}</h1>
        <p style={{ margin: 0, color: "var(--muted)" }}>{t.tagline}</p>
        <Link className="btn btn-primary" href="/login">{t.getStarted}</Link>
      </section>
      <p className="help" style={{ marginTop: 16, textAlign: "center" }}>
        <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/guidelines">Guidelines</a> · <a href="/waitlist">Waitlist</a> (draft)
      </p>
    </main>
  );
}
