import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listFriends } from "@/server/services/friends";
import { NewGroupForm } from "./NewGroupForm";

export const dynamic = "force-dynamic";

/** กลุ่มใหม่: ติ๊กเลือกเพื่อน (รวมตัวเอง ≤ 10) → ตั้งชื่อ → สร้าง → เข้าแชทกลุ่มทันที */
export default async function NewGroupPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/new/group");
  const friends = await listFriends(ctx);
  return (
    <AppShell title={u.newGroup} back="/new" tab="chats" isAdmin={me.is_app_admin}>
      <NewGroupForm u={u} friends={friends.map((f) => ({ id: f.id, name: f.display_name ?? f.username ?? "?", avatar_url: f.avatar_url }))} />
    </AppShell>
  );
}
