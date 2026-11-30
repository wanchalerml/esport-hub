import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LoginForm } from "./LoginForm";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { t } = await getDict();
  const sp = await searchParams;
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: 22 }}>{t.login}</h1>
        {!isSupabaseConfigured && <p className="banner">{t.notConfigured}</p>}
        {sp.error && <p className="err">{t.errors.generic}</p>}
        <LoginForm
          next={sp.next ?? "/home"}
          disabled={!isSupabaseConfigured}
          labels={{
            google: t.continueGoogle,
            discord: t.continueDiscord,
            orEmail: t.orEmail,
            email: t.email,
            sendLink: t.sendLink,
            linkSent: t.linkSent,
            generic: t.errors.generic,
          }}
        />
      </section>
    </main>
  );
}
