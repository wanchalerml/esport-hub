import { redirect } from "next/navigation";
import { signOut } from "@/app/actions";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { t } = await getDict();
  if (!isSupabaseConfigured) redirect("/");
  const supabase = await createClient();
  const { data: me } = await supabase.rpc("get_my_profile");
  if (!me) redirect("/login");
  if (!me.onboarded_at) redirect("/onboarding");
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: 22 }}>
          {t.welcome}, {me.display_name ?? me.username}
        </h1>
        <p className="help">@{me.username} · {me.country_zone?.toUpperCase()}</p>
        <p>{t.homeSoon}</p>
        <form action={signOut}>
          <button className="btn">{t.logout}</button>
        </form>
      </section>
    </main>
  );
}
