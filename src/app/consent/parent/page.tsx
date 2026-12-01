import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { getParentRequest } from "@/server/services/consent";
import { ParentDecision } from "./ParentDecision";

export const dynamic = "force-dynamic";

/** หน้าผู้ปกครอง (ไม่ต้องล็อกอิน) — แสดงข้อความยินยอมร่าง + เวอร์ชัน */
export default async function ParentConsentPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { locale, t } = await getDict();
  const token = (await searchParams).token ?? "";
  const ctx = await pageCtx();
  const req = await getParentRequest(ctx, token).catch(() => null);
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        {!req ? (
          <p className="err">{t.linkInvalid}</p>
        ) : (
          <>
            {req.consent.draft && <p className="banner">{t.draftBanner}</p>}
            <h1 style={{ margin: 0, fontSize: 20 }}>{req.consent[locale].title}</h1>
            <p className="help">
              {t.account}: @{req.username} · {t.version} {req.consent.version}
            </p>
            {req.consent[locale].body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <ParentDecision
              t={t}
              token={token}
              version={req.consent.version}
              locale={locale}
              agree={req.consent[locale].agree}
              decline={req.consent[locale].decline}
            />
          </>
        )}
      </section>
    </main>
  );
}
