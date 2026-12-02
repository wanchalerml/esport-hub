import { getDict } from "@/i18n/server";
import { MainNav, type Tab } from "./MainNav";
import { ListSkeleton } from "./Skeleton";

/**
 * โครงหน้าระหว่างโหลด (#esport-speed) — เมนูล่าง/ซ้ายอยู่ที่เดิม ไม่กระพริบ · prefetch ไว้ล่วงหน้าโดย TabLink
 * ไม่มีข้อมูลผู้ใช้ (ใช้แค่ภาษา) → ใช้ร่วมกันได้ปลอดภัย
 */
export async function TabLoading({ tab, title }: { tab: Exclude<Tab, null>; title?: keyof Awaited<ReturnType<typeof getDict>>["u"] }) {
  const { u } = await getDict();
  return (
    <div className="app">
      <header className="app-top">
        <h1 className="app-title">{title ? String(u[title]) : ""}</h1>
      </header>
      <main className="app-main" aria-busy="true">
        <ListSkeleton />
      </main>
      <MainNav u={u} tab={tab} />
    </div>
  );
}
