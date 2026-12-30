import { getDict } from "@/i18n/server";
import { CallSlot } from "./CallSlot";
import { MainNav, type Tab } from "./MainNav";
import { ListSkeleton } from "./Skeleton";
import { TopTabs } from "./TopTabs";

/**
 * โครงหน้าระหว่างโหลด (#esport-speed) — เมนูล่าง/ซ้ายอยู่ที่เดิม ไม่กระพริบ · prefetch ไว้ล่วงหน้าโดย TabLink
 * ไม่มีข้อมูลผู้ใช้ (ใช้แค่ภาษา) → ใช้ร่วมกันได้ปลอดภัย
 */
export async function TabLoading({ tab, title }: { tab: Exclude<Tab, null>; title?: keyof Awaited<ReturnType<typeof getDict>>["u"] }) {
  const { u } = await getDict();
  return (
    <div className="app">
      <header className="app-top">
        <h1 className="app-title">{title ? String(u[title]) : tab === "timeline" ? u.timeline.title : ""}</h1>
      </header>
      <TopTabs u={u} tab={tab} />
      <CallSlot />
      <main className="app-main" aria-busy="true">
        <ListSkeleton />
      </main>
      <MainNav u={u} tab={tab} />
    </div>
  );
}
