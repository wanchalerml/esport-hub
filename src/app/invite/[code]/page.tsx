import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { IconTile } from "@/components/IconTile";
import { L } from "@/components/L";
import { getDict } from "@/i18n/server";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** ลิงก์เชิญเซิร์ฟเวอร์เก่า (#chat-simple): ปิดแล้ว บอกสั้น ๆ ไม่ต้องล็อกอิน ไม่ตรวจโค้ด (ไม่บอกว่าเซิร์ฟเวอร์ไหนมีจริง) */
export default async function InvitePage() {
  const { u } = await getDict();
  return (
    <main className="wrap">
      <Header />
      <section className="card stack" style={{ textAlign: "center" }} data-testid="invite-closed">
        <div><IconTile name="link" tone="orange" size={64} /></div>
        <h1 style={{ margin: 0, fontSize: ts(20) }}>{u.inviteClosed}</h1>
        <p className="help" style={{ margin: 0 }}>{u.inviteClosedHelp}</p>
        <L href="/home" className="btn btn-primary"><Icon name="message-circle" size={20} /> {u.navChats}</L>
      </section>
    </main>
  );
}
