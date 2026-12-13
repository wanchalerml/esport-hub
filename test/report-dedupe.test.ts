/** #report-dedupe (superapp-82): รวมเรื่องคล้ายกัน (หน้า + error + คำสำคัญ) · N คนแจ้ง · เรียงตามจำนวนคน · ≥ 2 คน = คิว DEV · แอดมินรวม/แยกเอง · ตอบ/ปิดทั้งกลุ่ม */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { listReports, setReportState } from "../src/server/services/admin-reports";
import { assignGroup, keywords, mergeReports, pageKey, similarity, splitReport } from "../src/server/services/report-dedupe";
import { submitReport } from "../src/server/services/report-problem";
import { closeByDeploy, replyToReport } from "../src/server/services/report-reply";
import { mySupport } from "../src/server/services/support";
import { ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
async function report(uid: string, message: string, page: string, errors: { area: string; code: string }[] = []) {
  const { id } = await submitReport(ctxOf(uid), { message, page, images: [] }, null);
  // error ล่าสุดตั้งตรง ๆ (ในแอปมาจาก client_errors ของผู้ใช้)
  await env.DB.prepare("UPDATE feedback SET recent_errors = ? WHERE id = ?").bind(JSON.stringify(errors), id).run();
  await assignGroup(ctxOf(uid), id);
  return id;
}
const groupOf = async (id: string) => (await env.DB.prepare("SELECT group_id FROM feedback WHERE id = ?").bind(id).first<{ group_id: string | null }>())!.group_id;

describe("#report-dedupe", () => {
  it("pageKey ตัดรหัส/ตัวเลข/query · คำสำคัญไทย/อังกฤษ · ต่างหน้า = ไม่คล้าย · error ตรง = คล้ายมาก", () => {
    expect(pageKey("/chat/rooms/3f2a9c1d-aaaa-bbbb?x=1")).toBe("/rooms/:id");
    expect(pageKey("/rooms/abc123")).toBe(pageKey("/chat/rooms/zz9"));
    expect(pageKey("/chat")).toBe("/");
    expect([...keywords("ส่งข้อความเสียงไม่ได้ voice upload fails")]).toEqual(expect.arrayContaining(["ข้อความ", "เสียง", "voice", "upload", "fails"]));
    const a = { page: "/chat/rooms/1", message: "voice message upload fails", recent_errors: null };
    expect(similarity(a, { ...a, page: "/chat/settings" })).toBe(0);
    expect(similarity(a, { ...a, message: "the voice message upload fails again" })).toBeGreaterThan(0.25);
    expect(similarity(a, { ...a, message: "sticker picker is blank" })).toBe(0);
    const e = JSON.stringify([{ area: "voice", code: "upload_failed" }]);
    expect(similarity({ ...a, recent_errors: e }, { page: "/chat/rooms/9", message: "อัดเสียงแล้ว voice upload ไม่ไป", recent_errors: e })).toBeGreaterThanOrEqual(2);
    // error ล่าสุดเป็นของทั้งแอป: error ตรงแต่คนละเรื่อง = ไม่รวม
    expect(similarity({ ...a, recent_errors: e }, { page: "/chat/rooms/9", message: "sticker picker is blank", recent_errors: e })).toBe(0);
    expect(similarity(a, { ...a, message: "voice blank screen" })).toBe(0); // คำซ้ำ 1/6 < 40%
  });

  it("เรื่องคล้าย 3 คน → กลุ่มเดียว · หัวกลุ่มแถวเดียว 3 คนแจ้ง + คิว DEV · เรียงตามจำนวนคน · ต่างเรื่องไม่รวม", async () => {
    const admin = await mkUser({ admin: true });
    const [a, b, c, d] = [await mkUser(), await mkUser(), await mkUser(), await mkUser()];
    const tag = `zq${Date.now() % 100000}`;
    const err = [{ area: "dm", code: `${tag}_failed` }];
    const h = await report(a, `ส่งรูปใน DM ไม่ไป ${tag}`, "/chat/dm/u1", err);
    const m1 = await report(b, "รูปส่งไม่ได้เลย", "/chat/dm/u2", err);
    const m2 = await report(c, `photo send fails in dm ${tag} photo`, "/chat/dm/u3", []); // คนละภาษา = รวมไม่ได้อัตโนมัติ → แอดมินรวมเอง
    const solo = await report(d, `ปุ่มสติกเกอร์หาย ${tag}`, "/chat/settings", []);
    expect(await groupOf(h)).toBeNull();
    expect(await groupOf(m1)).toBe(h);
    expect(await groupOf(solo)).toBeNull();
    expect(await groupOf(m2)).toBeNull();
    await mergeReports(ctxOf(admin), m2, h.slice(0, 8));
    const list = await listReports(ctxOf(admin), { state: "new" });
    const ids = list.rows.map((r) => r.id);
    expect(ids).not.toContain(m1);
    expect(ids).not.toContain(m2);
    const row = list.rows.find((r) => r.id === h)!;
    expect(row.group).toMatchObject({ people: 3, size: 3, devQueue: true });
    expect(row.group.members.map((m) => m.id).sort()).toEqual([m1, m2].sort());
    expect(ids.indexOf(h)).toBeLessThan(ids.indexOf(solo)); // คนแจ้งมากกว่า = ก่อน
    expect(list.rows.find((r) => r.id === solo)!.group).toMatchObject({ people: 1, devQueue: false });
  });

  it("ตอบ/สถานะ/ปิดจาก deploy ที่หัวกลุ่ม = ทั้งกลุ่ม · ผู้แจ้งทุกคนได้ข้อความ 1 ครั้ง", async () => {
    const admin = await mkUser({ admin: true });
    const [a, b] = [await mkUser(), await mkUser()];
    const err = [{ area: "call", code: `grp${Date.now()}` }];
    const h = await report(a, "โทรแล้วสายตัด call drops", "/chat/call/1", err);
    const m = await report(b, "call drops ตลอด", "/chat/call/2", err);
    expect(await groupOf(m)).toBe(h);
    await setReportState(ctxOf(admin), h, "reviewing");
    expect((await env.DB.prepare("SELECT state FROM feedback WHERE id = ?").bind(m).first<{ state: string }>())!.state).toBe("reviewing");
    expect((await replyToReport(ctxOf(admin), h, { template: "looking" })).sent).toBe(2);
    for (const u of [a, b]) expect(((await mySupport(ctxOf(u))).messages as { report?: { id: string } }[]).filter((x) => x.report).length).toBe(1);
    const r = await closeByDeploy(ctxOf(null), { text: `Fixes report #${m.slice(0, 8)}`, ref: "abc1234" });
    expect(r.closed.sort()).toEqual([h, m].sort());
    expect((await env.DB.prepare("SELECT state FROM feedback WHERE id = ?").bind(h).first<{ state: string }>())!.state).toBe("fixed");
  });

  it("แยกออก: สมาชิก = เป็นเรื่องเดี่ยว · หัวกลุ่ม = สมาชิกถัดไปเป็นหัว (รับสถานะต่อ) · รวมกลุ่มเดียวกัน = 409 · ไม่ใช่แอดมิน = forbidden", async () => {
    const admin = await mkUser({ admin: true });
    const [a, b, c] = [await mkUser(), await mkUser(), await mkUser()];
    const err = [{ area: "x", code: `sp${Date.now()}` }];
    const h = await report(a, "หน้าขาว blank home", "/chat/home", err);
    const m1 = await report(b, "blank home ทั้งหน้า", "/chat/home", err);
    const m2 = await report(c, "blank home page", "/chat/home", err);
    await expect(mergeReports(ctxOf(a), m1, h)).rejects.toEqual(code("forbidden"));
    await expect(mergeReports(ctxOf(admin), m1, h)).rejects.toEqual(code("same_group"));
    await setReportState(ctxOf(admin), h, "reviewing");
    await splitReport(ctxOf(admin), m2);
    expect(await groupOf(m2)).toBeNull();
    expect((await env.DB.prepare("SELECT group_manual FROM feedback WHERE id = ?").bind(m2).first<{ group_manual: number }>())!.group_manual).toBe(1);
    const r = await splitReport(ctxOf(admin), h);
    expect(r.head).toBe(m1);
    expect(await groupOf(m1)).toBeNull();
    expect((await env.DB.prepare("SELECT state FROM feedback WHERE id = ?").bind(m1).first<{ state: string }>())!.state).toBe("reviewing");
    await expect(splitReport(ctxOf(admin), h)).rejects.toEqual(code("not_grouped"));
    await mergeReports(ctxOf(admin), m2, m1);
    expect(await groupOf(m2)).toBe(m1);
  });
});
