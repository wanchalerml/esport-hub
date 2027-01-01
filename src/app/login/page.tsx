import { Header } from "@/components/Header";
import { Pic3d } from "@/components/Pic3d";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { isBeta } from "@/server/services/safety-admin";
import { LoginForm } from "./LoginForm";
import { WipeLocal } from "@/components/WipeLocal";
import { AgeConfirmLine } from "@/components/AgeConfirmLine";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { t, u } = await getDict();
  const beta = isBeta((await pageCtx()).env);
  const sp = await searchParams;
  const next = sp.next?.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/home";
  return (
    <main className="wrap">
      <Header />
      <WipeLocal />
      <section className="card stack login">
        <Pic3d name="chat" width={132} eager />
        <h1 style={{ margin: "4px 0 0", fontSize: ts(24), textAlign: "center" }}>{t.login}</h1>
        {sp.error && <p className="err">{(t.errors as Record<string, string>)[sp.error] ?? `${t.errors.generic} (${sp.error})`}</p>}
        <LoginForm
          next={next}
          labels={{
            google: t.continueGoogle,
            inAppNote: u.inApp.googleNote,
            orEmail: t.orEmail,
            email: t.email,
            sendLink: t.sendLink,
            linkSent: t.linkSent,
            generic: t.errors.generic,
          }}
        />
        <AgeConfirmLine u={u} />
      </section>
      <p className="help" style={{ marginTop: 16, textAlign: "center" }}>
        <a href="/chat/help">{u.guideLink}</a> · <a href="/chat/terms">Terms</a> · <a href="/chat/privacy">Privacy</a> · <a href="/chat/guidelines">Guidelines</a> {beta && <> · <a href="/chat/waitlist">Waitlist</a></>}
      </p>
    </main>
  );
}
