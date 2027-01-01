import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { getWithdrawInfo } from "@/server/services/consent";
import { WithdrawButton } from "./WithdrawButton";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** ผู้ปกครองถอนความยินยอม (ลิงก์จากอีเมลยืนยัน · ไม่ต้องล็อกอิน) */
export default async function WithdrawPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { t } = await getDict();
  const token = (await searchParams).token ?? "";
  const info = await getWithdrawInfo(await pageCtx(), token).catch(() => null);
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: ts(22) }}>{t.withdrawTitle}</h1>
        {!info ? (
          <p className="err">{t.linkInvalid}</p>
        ) : info.status === "withdrawn" ? (
          <p role="status">{t.withdrawn}</p>
        ) : (
          <>
            <p>{t.account}: @{info.username}</p>
            <p>{t.withdrawBody}</p>
            <WithdrawButton t={t} token={token} />
          </>
        )}
      </section>
    </main>
  );
}
