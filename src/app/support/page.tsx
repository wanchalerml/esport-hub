import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { mySupport } from "@/server/services/support";
import { myAssistant } from "@/server/services/assistant";
import { SupportChat } from "./SupportChat";
import { EyeGallery } from "./EyeGallery";
import { AssistantCallButton, AssistantTitle } from "./AssistantHeader";
import { mediaStatus } from "@/server/services/support-media";

export const dynamic = "force-dynamic";

/** แชทแอดมิน AI (#esport-ai-admin) — ปักหมุดบนสุดในรายการแชท + ทางเข้าจากตั้งค่า//help */
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { u, t, locale } = await getDict();
  const { ctx } = await requirePage("/support");
  // ?preview=eyes = ตัวอย่างสีหน้า/ท่าทางทั้งหมด (ให้ทีม/Kelvin ดู · ไม่มีข้อมูลผู้ใช้)
  if ((await searchParams).preview === "eyes") {
    return (
      <AppShell title={u.sup.title} back="/support" tab="chats" wide>
        <EyeGallery />
      </AppShell>
    );
  }
  const initial = await mySupport(ctx);
  const asst = await myAssistant(ctx);
  const media = await mediaStatus(ctx);
  return (
    <AppShell title={`${asst.name} · ${u.sup.title}`} titleNode={<AssistantTitle u={u} name={asst.name} />} actions={initial.notice ? <AssistantCallButton u={u} /> : undefined} back="/home" tab="chats" wide>
      <SupportChat u={u} locale={locale} initial={initial} sendLabel={t.send} media={media} assistantName={asst.name} />
    </AppShell>
  );
}
