import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { isBeta } from "@/server/services/safety-admin";
import { WaitlistForm } from "./WaitlistForm";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** หน้ารอคิวเบต้า (ไม่ต้องล็อกอิน) — เก็บอีเมลพร้อมการยินยอม */
export default async function WaitlistPage() {
  // เปิดให้ทุกคนสมัครแล้ว (BETA_MODE=0) → ไม่มีหน้ารอคิว
  if (!isBeta((await pageCtx()).env)) notFound();
  const { t, u } = await getDict();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: ts(22) }}>{u.waitlistTitle}</h1>
        <p className="help" style={{ margin: 0 }}>{u.betaNote}</p>
        <WaitlistForm u={u} emailLabel={t.email} />
        <p className="help" style={{ margin: 0 }}>
          <L href="/privacy">{u.privacy}</L>
        </p>
      </section>
    </main>
  );
}
