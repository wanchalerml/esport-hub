import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { AppError } from "@/server/errors";
import { labStatus } from "@/server/services/stt-lab";
import { LabClient } from "./LabClient";

export const dynamic = "force-dynamic";

/** #lao-record-verify: หน้าอัดเสียงลาว 40 ประโยค (ลิงก์เชิญเท่านั้น · ไม่มีเมนูไปหน้านี้) */
export default async function VoiceLabPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { u, locale } = await getDict();
  const { ctx } = await requirePage(`/voice-lab/${token}`);
  let status: Awaited<ReturnType<typeof labStatus>> | null = null;
  try {
    status = await labStatus(ctx, token);
  } catch (e) {
    if (!(e instanceof AppError) || e.status !== 404) throw e;
  }
  return (
    <AppShell solid title={u.labTitle} back="/home" tab={null}>
      {status ? <LabClient u={u} locale={locale} token={token} initial={status} /> : <p className="help" data-testid="lab-invalid">{u.labInvalid}</p>}
    </AppShell>
  );
}
