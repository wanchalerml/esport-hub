/** #chat-list-icons (issue #271): แยกชนิดข้อความล่าสุด · คนพิมพ์อีโมจีเองต้องไม่กลายเป็นของระบบ · push ใช้ข้อความเดิม */
import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import css from "../src/app/globals.css?raw";
import { loadLocale } from "../src/i18n/load";
import { messagePush } from "../src/server/services/push";
import { missedFrom, parsePreview, previewLabel, typedPreview } from "../src/lib/chat-preview";
import { listChats } from "../src/server/services/chats";
import { startDm } from "../src/server/services/dm";
import { sendFriendRequest } from "../src/server/services/friends";
import { ctxOf, mkUser } from "./helpers";

async function pair() {
  const [a, b] = [await mkUser({ name: "Ann" }), await mkUser({ name: "Bob" })];
  await sendFriendRequest(ctxOf(a), { user_id: b });
  await sendFriendRequest(ctxOf(b), { user_id: a });
  const room = `dm:${await startDm(ctxOf(a), b)}`;
  return { a, b, room, stub: env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName(room)) };
}
type Inst = { lastPreview: () => { text: string } | null; flushNow: () => Promise<void> };

describe("#chat-list-icons", () => {
  it("รูปแบบของระบบครบ 8 ชนิด · อย่างอื่น = ข้อความ", () => {
    expect(["🎤 0:12", "📞", "📹", "📷", "📷 3", "📎 บิล มกรา.pdf", "📍", "👤 คอนแทค", "🙂"].map(parsePreview)).toEqual([
      { kind: "voice", detail: "0:12" }, { kind: "missed" }, { kind: "missedVideo" }, { kind: "photo" }, { kind: "photo", detail: "3" },
      { kind: "file", detail: "บิล มกรา.pdf" }, { kind: "location" }, { kind: "contact" }, { kind: "sticker" },
    ]);
    for (const s of ["สวัสดี", "📞 โทรมานะ", "🎤", "🎤 0:5", "📷 สวย", "🙂🙂", "ดู 📍", "", "👤"]) expect(parsePreview(s), s).toEqual({ kind: "text", text: s });
  });

  it("ข้อความที่พิมพ์เองหน้าตาเหมือนระบบ → ยังเป็นข้อความเดิม · ข้อความทั่วไปไม่ถูกแตะ", () => {
    for (const s of ["📞", "📹", "🎤 0:05", "📷", "📷 2", "📎 งาน.pdf", "📍", "👤 ฉันเอง", "🙂"]) {
      expect(typedPreview(s)).toBe(`\u2060${s}`);
      expect(parsePreview(typedPreview(s))).toEqual({ kind: "text", text: s });
    }
    expect(typedPreview("สวัสดี 📞")).toBe("สวัสดี 📞");
  });

  it("คำที่เห็น/ค้นหาได้ครบ 6 ภาษา ไม่มีอีโมจี · คนโทรเองเห็น 'ไม่มีผู้รับสาย'", async () => {
    for (const l of ["th", "en", "zh-Hans", "ko", "lo", "vi"] as const) {
      const { u } = await loadLocale(l);
      for (const s of ["🎤 0:12", "📞", "📹", "📷 3", "📍", "👤 x", "🙂"]) {
        const w = previewLabel(parsePreview(s), u, false);
        expect(w.length, `${l} ${s}`).toBeGreaterThan(1);
        expect(w).not.toMatch(/\p{Extended_Pictographic}/u);
      }
      expect(previewLabel({ kind: "missed" }, u, true)).toBe(u.noAnswer);
      expect(previewLabel({ kind: "missedVideo" }, u, true)).toBe(u.noAnswer);
      expect(previewLabel({ kind: "missedVideo" }, u, false)).toBe(u.missedVideoCall);
    }
    const { u } = await loadLocale("th");
    expect(previewLabel(parsePreview("📷 3"), u, false)).toContain("รูป");
  });

  it("พิมพ์ 📞 / 🎤 0:05 (ส่งใหม่และแก้ข้อความ) ไม่เป็นของระบบ · คิว push ได้ตัวอักษรเดิม", async () => {
    const { a, b, room, stub } = await pair();
    const last = () => runInDurableObject(stub, (i) => (i as unknown as Inst).lastPreview()?.text);
    // ในเทสต์ไม่มีคีย์ push (ไม่เข้าคิวจริง) → จดข้อความที่ห้องส่งให้คิว
    await runInDurableObject(stub, (i) => {
      const r = i as unknown as { sent: (string | null)[]; queuePush: (...a: [string, string, string | null, string | null]) => Promise<void> };
      r.sent = [];
      r.queuePush = async (...x) => void r.sent.push(x[3]);
    });
    const pushed = () => runInDurableObject(stub, (i) => [...(i as unknown as { sent: string[] }).sent]);
    const m = await stub.sendMessage(room, a, { content: "📞" });
    expect(await last()).toBe("\u2060📞");
    await stub.sendMessage(room, a, { content: "🎤 0:05" });
    expect(await last()).toBe("\u2060🎤 0:05");
    expect((await pushed()).map((s) => messagePush(s))).toMatchObject([{ ptype: "text", body: "📞" }, { ptype: "text", body: "🎤 0:05" }]); // #notify-look: แจ้งเตือนเห็นตามที่พิมพ์
    const n = await stub.sendMessage(room, a, { content: "สวัสดี" });
    await stub.editMessage(a, n.id, "📹");
    expect(await last()).toBe("\u2060📹");
    expect(m.content).toBe("📞"); // ตัวข้อความในห้องไม่ถูกแตะ
    await stub.sendMessage(room, a, { location: { lat: 13.75, lng: 100.5, acc: 10 } });
    expect(await last()).toBe("📍");
    await runInDurableObject(stub, (i) => (i as unknown as Inst).flushNow());
    expect((await listChats(ctxOf(a))).find((r) => r.room === room)).toMatchObject({ preview: "📍", preview_mine: true });
    expect((await listChats(ctxOf(b))).find((r) => r.room === room)).toMatchObject({ preview: "📍", preview_mine: false, preview_author: "Ann" });
  });

  it("CSS: แผ่น 24px มุม 8 · คำแดงตามใบสั่ง · หมุดสีแอป", () => {
    expect(css).toMatch(/\.pv-tile \{[^}]*width: 24px; height: 24px;[^}]*border-radius: 8px/);
    expect(css).toMatch(/^:root \{[^}]*--missed: #B3123B; \}/m);
    expect(css).toMatch(/^html\[data-arena-theme="dark"\] \{[^}]*--missed: #FF9DAB; \}/m);
    expect(css).toMatch(/\.row-pin \{ color: var\(--accent\)/);
  });
});

describe("#tap-callback (issue #274): แถวไหนแตะโทรกลับได้", () => {
  const row = (preview: string | null, o: { kind?: string; preview_mine?: boolean } = {}) => missedFrom({ kind: "dm", preview_mine: false, preview, ...o });
  it("สายที่ไม่ได้รับของอีกฝ่ายใน DM เท่านั้น · ชนิดสายตรงกับที่พลาด", () => {
    expect([row("📞"), row("📹")]).toEqual(["voice", "video"]);
    expect([row("📞", { preview_mine: true }), row("📞", { kind: "group" }), row(typedPreview("📞")), row("สวัสดี"), row(null)]).toEqual([null, null, null, null, null]);
  });
});
