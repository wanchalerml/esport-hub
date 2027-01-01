import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listPairs } from "@/server/services/stt-pairs";
import { AdminSttPairs } from "./AdminSttPairs";

export const dynamic = "force-dynamic";

/** แอดมิน: ตรวจคู่ เสียง + คำถอดเดิม + คำที่เจ้าของแก้ (#stt-correct) → ชุดทดสอบ + คำศัพท์ช่วยถอดเสียง · ไม่แสดงตัวตนผู้อัด */
export default async function AdminSttPairsPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/admin/stt-pairs");
  if (!me.is_app_admin) notFound();
  return (
    <AppShell solid title={u.sttAdminTitle} back="/admin" tab="settings" isAdmin wide>
      <AdminSttPairs u={u} initial={await listPairs(ctx, "pending")} />
    </AppShell>
  );
}
