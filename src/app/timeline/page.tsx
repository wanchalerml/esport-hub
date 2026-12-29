import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { timelineOn } from "@/server/services/posts";
import { TimelineClient } from "./TimelineClient";

export const dynamic = "force-dynamic";

/** ไทม์ไลน์เพื่อน (#timeline · issue #213): ฟีดโหลดจาก API ตอนเปิด (no-store) → เลิกเป็นเพื่อน/บล็อกแล้วไม่ค้างในหน้า */
export default async function TimelinePage() {
  const { u, locale } = await getDict();
  const { ctx, me } = await requirePage("/timeline");
  if (!timelineOn(ctx)) notFound();
  return (
    <AppShell title={u.timeline.title} back="/friends" tab="friends" isAdmin={me.is_app_admin}>
      <TimelineClient u={u} locale={locale} />
    </AppShell>
  );
}
