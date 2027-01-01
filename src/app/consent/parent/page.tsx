import { Header } from "@/components/Header";
import { legalLocale } from "@/i18n/dict";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { getParentRequest } from "@/server/services/consent";
import { ParentDecision } from "./ParentDecision";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** หน้าผู้ปกครอง (ไม่ต้องล็อกอิน) — แสดงข้อความยินยอมร่าง + เวอร์ชัน */
export default async function ParentConsentPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { locale, t } = await getDict();
  const token = (await searchParams).token ?? "";
  const ctx = await pageCtx();
  const req = await getParentRequest(ctx, token).catch(() => null);
  const legal = legalLocale(locale); // ข้อความยินยอมมีเฉพาะร่าง th/en
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        {!req ? (
          <p className="err">{t.linkInvalid}</p>
        ) : (
          <>
            {req.consent.draft && <p className="banner">{t.draftBanner}</p>}
            {legal !== locale && t.legalFallbackNote && <p className="banner" lang={locale}>{t.legalFallbackNote}</p>}
            <h1 style={{ margin: 0, fontSize: ts(20) }}>{req.consent[legal].title}</h1>
            <p className="help">
              {t.account}: @{req.username} · {t.version} {req.consent.version}
            </p>
            {req.consent[legal].body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <ParentDecision
              t={t}
              token={token}
              version={req.consent.version}
              locale={legal}
              agree={req.consent[legal].agree}
              decline={req.consent[legal].decline}
            />
          </>
        )}
      </section>
    </main>
  );
}
