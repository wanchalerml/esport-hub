/** #report-reply (superapp-80 + 00:53/00:54): ตอบผู้แจ้งเข้าแชทผู้ช่วย · ปุ่ม ใช้ได้แล้ว/ยังไม่ได้ · ปิดอัตโนมัติ 3 วัน · แจ้งซ้ำ = เปิดกลับ */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { listReports } from "../src/server/services/admin-reports";
import { submitReport } from "../src/server/services/report-problem";
import { AUTO_CLOSE_MS, autoCloseReports, confirmFixed, followupImage, reopenOnRepeat, replyToReport, reportNotFixed } from "../src/server/services/report-reply";
import { mySupport } from "../src/server/services/support";
import { ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 9, 9, 9]);
type M = { role: string; content: string; report?: { id: string; kind: string | null; outcome: string | null; latest: boolean } };

describe("#report-reply", () => {
  it("แอดมินเท่านั้น · ข้อความสำเร็จรูปเป็นภาษาแอปของผู้แจ้ง · แก้แล้ว = ปุ่มยืนยันในแชทผู้แจ้ง + เรื่อง = แก้แล้ว", async () => {
    const admin = await mkUser({ admin: true });
    const who = await mkUser();
    await env.DB.prepare("UPDATE profiles SET ui_locale = 'en' WHERE id = ?").bind(who).run();
    const { id } = await submitReport(ctxOf(who), { message: "voice fails", images: [] }, null);
    await expect(replyToReport(ctxOf(who), id, { template: "fixed" })).rejects.toEqual(code("forbidden"));
    await expect(replyToReport(ctxOf(admin), id, {})).rejects.toEqual(code("empty"));
    await replyToReport(ctxOf(admin), id, { template: "looking" });
    expect((await env.DB.prepare("SELECT state, replied_at FROM feedback WHERE id = ?").bind(id).first<{ state: string; replied_at: number }>())!.state).toBe("reviewing");
    await replyToReport(ctxOf(admin), id, { template: "fixed" });
    const msgs = (await mySupport(ctxOf(who))).messages as M[];
    const team = msgs.filter((m) => m.report?.id === id);
    expect(team.map((m) => m.role)).toEqual(["admin", "admin"]);
    expect(team[0].content).toMatch(/looking into it/);
    expect(team[1].content).toMatch(/fixed the problem/);
    expect(team[1].report).toEqual({ id, kind: "fixed", outcome: null, latest: true });
    expect(await env.DB.prepare("SELECT state, status, outcome FROM feedback WHERE id = ?").bind(id).first()).toEqual({ state: "fixed", status: "done", outcome: null });
    // พิมพ์เองได้
    await replyToReport(ctxOf(admin), id, { text: "ทดสอบพิมพ์เอง" });
    expect(((await mySupport(ctxOf(who))).messages as M[]).some((m) => m.content === "ทดสอบพิมพ์เอง" && m.report?.id === id)).toBe(true);
  });

  it("ใช้ได้แล้ว = confirmed · คนอื่นกดแทนไม่ได้ · ยังไม่แจ้งแก้แล้ว = not_fixed_yet", async () => {
    const admin = await mkUser({ admin: true });
    const who = await mkUser();
    const other = await mkUser();
    const { id } = await submitReport(ctxOf(who), { message: "ห้องค้าง", images: [] }, null);
    await expect(confirmFixed(ctxOf(who), id)).rejects.toEqual(code("not_fixed_yet"));
    await replyToReport(ctxOf(admin), id, { template: "fixed" });
    await expect(confirmFixed(ctxOf(other), id)).rejects.toEqual(code("not_found"));
    await confirmFixed(ctxOf(who), id);
    expect((await env.DB.prepare("SELECT outcome FROM feedback WHERE id = ?").bind(id).first<{ outcome: string }>())!.outcome).toBe("confirmed");
    expect(((await mySupport(ctxOf(who))).messages as M[]).find((m) => m.report?.kind === "fixed")!.report!.outcome).toBe("confirmed");
  });

  it("ยังไม่ได้ + รูปใหม่ = เปิดเรื่องกลับ (ใหม่ · ขึ้นหน้าคิว) · แอดมินเห็นอาการล่าสุด + รูป · ข้อความระบบในแชท", async () => {
    const admin = await mkUser({ admin: true });
    const who = await mkUser();
    const { id } = await submitReport(ctxOf(who), { message: "เสียงไม่ออก", images: [] }, null);
    await replyToReport(ctxOf(admin), id, { template: "fixed" });
    const r = await reportNotFixed(ctxOf(who), id, { note: "ยังเงียบอยู่", images: [PNG] });
    expect(r.images).toBe(1);
    expect(await env.DB.prepare("SELECT state, status, outcome FROM feedback WHERE id = ?").bind(id).first()).toEqual({ state: "new", status: "open", outcome: "not_fixed" });
    const list = await listReports(ctxOf(admin), { state: "new" });
    const row = list.rows.find((x) => x.id === id)!;
    expect(list.rows[0].id).toBe(id); // เปิดกลับล่าสุด = บนสุดของแท็บใหม่
    expect(row.followups).toEqual([expect.objectContaining({ note: "ยังเงียบอยู่", images: 1 })]);
    await expect(followupImage(ctxOf(who), r.followup, 1)).rejects.toEqual(code("forbidden"));
    expect((await followupImage(ctxOf(admin), r.followup, 1)).mime).toBe("image/png");
    const msgs = (await mySupport(ctxOf(who))).messages as M[];
    expect(msgs.at(-1)!.role).toBe("system");
    await expect(reportNotFixed(ctxOf(who), id, { images: [new Uint8Array(20)] })).rejects.toEqual(code("unsupported_type"));
  });

  it("ไม่กดใน 3 วัน = ปิดอัตโนมัติ (แยกจากยืนยัน) · คนเดิมแจ้งหน้าเดิมซ้ำ = เปิดเรื่องเดิมกลับ", async () => {
    const admin = await mkUser({ admin: true });
    const who = await mkUser();
    const { id } = await submitReport(ctxOf(who), { message: "แผนที่ไม่ขึ้น", page: "/chat/c/abc", images: [] }, null);
    await replyToReport(ctxOf(admin), id, { template: "fixed" });
    await env.DB.prepare("UPDATE feedback SET fixed_notice_at = ? WHERE id = ?").bind(Date.now() - AUTO_CLOSE_MS - 1000, id).run();
    expect(await autoCloseReports(ctxOf(null))).toBeGreaterThanOrEqual(1);
    expect((await env.DB.prepare("SELECT outcome FROM feedback WHERE id = ?").bind(id).first<{ outcome: string }>())!.outcome).toBe("auto_closed");
    // หน้าอื่น = ไม่เปิดกลับ
    const other = await submitReport(ctxOf(who), { message: "อีกเรื่อง", page: "/chat/home", images: [] }, null);
    expect(await reopenOnRepeat(ctxOf(who), other.id)).toBeNull();
    const again = await submitReport(ctxOf(who), { message: "แผนที่ไม่ขึ้นอีกแล้ว", page: "/chat/c/abc", images: [] }, null);
    expect(await reopenOnRepeat(ctxOf(who), again.id)).toBe(id);
    expect(await env.DB.prepare("SELECT state, outcome FROM feedback WHERE id = ?").bind(id).first()).toEqual({ state: "new", outcome: "not_fixed" });
  });
});
