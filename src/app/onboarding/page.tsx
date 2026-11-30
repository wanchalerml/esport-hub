import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { OnboardingForm } from "./OnboardingForm";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const { locale, t } = await getDict();
  if (!isSupabaseConfigured) redirect("/");
  const supabase = await createClient();
  const [{ data: me }, { data: zones }] = await Promise.all([
    supabase.rpc("get_my_profile"),
    supabase.from("country_zones").select("code, name_th, name_en").order("sort"),
  ]);
  if (!me) redirect("/login");
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: 22 }}>{t.onboardingTitle}</h1>
        <OnboardingForm
          t={t}
          hasBirthDate={Boolean(me.birth_date)}
          defaults={{ username: me.username ?? "", display_name: me.display_name ?? "", country_zone: me.country_zone ?? "th" }}
          zones={(zones ?? []).map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        />
      </section>
    </main>
  );
}
