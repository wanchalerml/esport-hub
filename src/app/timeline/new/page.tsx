import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listFriends } from "@/server/services/friends";
import { meetOption } from "@/server/services/party";
import { timelineOn } from "@/server/services/posts";
import { ComposeClient } from "./ComposeClient";

export const dynamic = "force-dynamic";

/** สร้างโพสต์ (#timeline) */
export default async function NewPostPage() {
  const { u } = await getDict();
  const { ctx, me } = await requirePage("/timeline/new");
  if (!timelineOn(ctx)) notFound();
  return (
    <AppShell title={u.timeline.compose} back="/timeline" tab="friends" isAdmin={me.is_app_admin}>
      <ComposeClient u={u} friends={await listFriends(ctx)} meet={await meetOption(ctx, me.id)} />
    </AppShell>
  );
}
