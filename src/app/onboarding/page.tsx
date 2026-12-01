import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { Logo } from "@/components/Logo";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { getMyProfile, listZones, needsBetaCode } from "@/server/services/profiles";
import { OnboardingForm } from "./OnboardingForm";

export const dynamic = "force-dynamic";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { locale, t, u } = await getDict();
  const ctx = await pageCtx();
  if (!ctx.userId) redirect("/login?next=/onboarding");
  const [me, zones] = await Promise.all([getMyProfile(ctx), listZones(ctx)]);
  const sp = await searchParams;
  const next = sp.next?.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/home";
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <Logo size={64} className="hero-logo" />
        <h1 style={{ margin: 0, fontSize: 22 }}>{t.onboardingTitle}</h1>
        <OnboardingForm
          t={t}
          u={u}
          beta={await needsBetaCode(ctx, me)}
          next={next}
          hasBirthDate={Boolean(me.birth_date)}
          defaults={{ username: me.username ?? "", display_name: me.display_name ?? "", country_zone: me.country_zone ?? "th" }}
          zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))}
        />
      </section>
    </main>
  );
}
