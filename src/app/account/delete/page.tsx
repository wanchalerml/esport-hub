import { Header } from "@/components/Header";
import { DeleteAccountForm } from "@/components/DeleteAccountForm";
import { L } from "@/components/L";
import { legalLocale } from "@/i18n/dict";
import { getDict } from "@/i18n/server";
import { ACCOUNT_DELETION_TEXT } from "@/legal/account-deletion";
import { pageCtx } from "@/lib/page-ctx";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/**
 * #play-account-pages (Kelvin 15 ธ.ค.): หน้าลบบัญชีสาธารณะสำหรับ Google Play (เปิดได้โดยไม่ติดตั้งแอป · ไม่ต้องล็อกอินก็อ่านขั้นตอนได้)
 * ล็อกอินอยู่ (ทุกสถานะ รวมรอผู้ปกครองยินยอม/ระงับ) = ลบได้ทันทีที่หน้านี้ · ยังไม่ล็อกอิน = ปุ่มเข้าสู่ระบบแล้วกลับมาหน้านี้
 * ข้อความ "ลบอะไร/เก็บอะไร" = ช่องของ Kelvin/ทนาย (src/legal/account-deletion.ts)
 */
export default async function AccountDeletePage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { locale, u } = await getDict();
  const done = (await searchParams).done === "1";
  const ctx = await pageCtx();
  const legal = legalLocale(locale);
  const text = ACCOUNT_DELETION_TEXT[legal];
  return (
    <main className="wrap">
      <Header />
      <article className="card stack" data-testid="account-delete">
        <h1 style={{ margin: 0, fontSize: ts(22) }}>{u.acctDelTitle}</h1>
        {done ? (
          <p role="status" data-testid="account-delete-done">{u.acctDelDone}</p>
        ) : (
          <>
            <p style={{ margin: 0 }}>{u.acctDelIntro}</p>
            <ol style={{ margin: 0, paddingInlineStart: 20 }}>
              {u.acctDelSteps.map((s) => <li key={s}>{s}</li>)}
            </ol>
            <p className="help" style={{ margin: 0 }}>{u.deleteWarn}</p>
            {ctx.userId ? (
              <DeleteAccountForm u={u} />
            ) : (
              <L href="/login?next=%2Faccount%2Fdelete" className="btn" data-testid="account-delete-login">{u.acctDelLogin}</L>
            )}
          </>
        )}
        <section lang={legal}>
          <h2 style={{ fontSize: ts(16), margin: "8px 0 4px" }}>{u.acctDelDataTitle}</h2>
          {text.length ? text.map((p, i) => <p key={i} style={{ margin: "0 0 6px" }}>{p}</p>) : <p className="help" style={{ margin: 0 }} data-testid="account-delete-pending">{u.acctDelDataPending}</p>}
        </section>
      </article>
      <p className="help" style={{ marginTop: 12 }}>
        <L href="/privacy">{u.privacy}</L> · <L href="/terms">{u.terms}</L> · <L href="/guidelines">{u.guidelines}</L>
      </p>
    </main>
  );
}
