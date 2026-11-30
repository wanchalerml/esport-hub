import Link from "next/link";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export default async function Landing() {
  const { t } = await getDict();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{t.appName}</h1>
        <p style={{ margin: 0, color: "var(--muted)" }}>{t.tagline}</p>
        {!isSupabaseConfigured && <p className="banner">{t.notConfigured}</p>}
        <Link className="btn btn-primary" href="/login">{t.getStarted}</Link>
      </section>
    </main>
  );
}
