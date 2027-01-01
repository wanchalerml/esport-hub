import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { getDict } from "@/i18n/server";
import { pageCtx } from "@/lib/page-ctx";
import { previewLoginEnabled } from "@/server/auth/preview-login";
import { PreviewLoginForm } from "./PreviewLoginForm";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** ล็อกอินทดสอบ — เฉพาะ preview บน workers.dev ที่ตั้ง PREVIEW_LOGIN_SECRET (production = 404 เสมอ) */
export default async function PreviewLoginPage() {
  const ctx = await pageCtx();
  const { u } = await getDict();
  if (!previewLoginEnabled(ctx.env, (await headers()).get("host") ?? "")) notFound();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: ts(20) }}>{u.previewLoginTitle}</h1>
        <p className="banner">{u.previewLoginNote}</p>
        <PreviewLoginForm u={u} />
      </section>
    </main>
  );
}
