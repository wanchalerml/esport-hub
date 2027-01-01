import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { myConsentStatus } from "@/server/services/consent";
import { getMyProfile } from "@/server/services/profiles";
import { ConsentRequestForm } from "./ConsentRequestForm";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** หน้ารอยืนยัน — หน้าเดียวที่บัญชีรอผู้ปกครองยินยอม/ถูกระงับ ใช้ได้ */
export default async function ConsentPage() {
  const { locale, t } = await getDict();
  const ctx = await pageCtx();
  if (!ctx.userId) redirect("/login");
  const me = await getMyProfile(ctx);
  if (me.account_status === "active") redirect("/home");
  if (me.account_status === "onboarding") redirect("/onboarding");
  const st = await myConsentStatus(ctx);
  const deadline = st ? new Date(st.deadline_at).toLocaleDateString(locale === "th" ? "th-TH" : "en-GB", { dateStyle: "long" }) : "";
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        {me.account_status === "suspended" ? (
          <>
            <h1 style={{ margin: 0, fontSize: ts(22) }}>{t.suspendedTitle}</h1>
            <p>{t.suspendedBody}</p>
          </>
        ) : (
          <>
            <h1 style={{ margin: 0, fontSize: ts(22) }}>{t.consentWaitTitle}</h1>
            <p>{t.consentWaitBody}</p>
            {st && (
              <p className="banner">
                {t.deadline}: <strong>{deadline}</strong>
                <br />
                {t.deadlineNote}
              </p>
            )}
            <ConsentRequestForm t={t} sentTo={st?.parent_email ?? null} sendsLeft={st?.sends_left ?? 0} />
          </>
        )}
        <p className="help">{t.account}: @{me.username}</p>
      </section>
    </main>
  );
}
