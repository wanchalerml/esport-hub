import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { pageCtx } from "@/lib/page-ctx";
import { previewLoginEnabled } from "@/server/auth/preview-login";
import { PreviewLoginForm } from "./PreviewLoginForm";

export const dynamic = "force-dynamic";

/** ล็อกอินทดสอบ — เฉพาะ preview บน workers.dev ที่ตั้ง PREVIEW_LOGIN_SECRET (production = 404 เสมอ) */
export default async function PreviewLoginPage() {
  const ctx = await pageCtx();
  if (!previewLoginEnabled(ctx.env, (await headers()).get("host") ?? "")) notFound();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack">
        <h1 style={{ margin: 0, fontSize: 20 }}>Preview login (ทดสอบเท่านั้น)</h1>
        <p className="banner">ใช้ได้เฉพาะ preview · ไม่มีบน arena.aaiixz.com · ใส่อีเมลอะไรก็ได้เพื่อสร้าง/เข้าบัญชีทดสอบ</p>
        <PreviewLoginForm />
      </section>
    </main>
  );
}
