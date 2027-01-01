import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { reviewerLoginEnabled } from "@/server/auth/reviewer-login";
import { ReviewerLoginForm } from "./ReviewerLoginForm";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** #reviewer-login: ผู้ตรวจ Google Play · ไม่อยู่ในเมนู (ลิงก์ตรง /chat/login/review ในคำอธิบาย Play) · ปิดสวิตช์ = 404 */
export default async function ReviewerLoginPage() {
  const ctx = await pageCtx();
  const { u } = await getDict();
  if (!(await reviewerLoginEnabled(ctx))) notFound();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: ts(20) }}>{u.reviewerLoginTitle}</h1>
        <p className="muted">{u.reviewerLoginNote}</p>
        <ReviewerLoginForm u={u} />
      </section>
    </main>
  );
}
