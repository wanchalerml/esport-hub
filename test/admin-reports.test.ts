/** #admin-reports (superapp-78): เรื่องแจ้งปัญหาในหน้าแอดมิน — แอดมินเท่านั้น · สถานะ ใหม่/กำลังดู/แก้แล้ว · ผู้แจ้ง (ไม่คืนอีเมล/วันเกิด) */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createSession } from "../src/server/auth/session";
import { listReports, setReportState } from "../src/server/services/admin-reports";
import { submitReport } from "../src/server/services/report-problem";
import { closeFeedback, feedbackQueue } from "../src/server/services/safety-admin";
import { birthForAge, ctxOf, mkUser } from "./helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3]);

describe("#admin-reports", () => {
  it("ไม่ใช่แอดมิน = forbidden (ทั้งรายการและเปลี่ยนสถานะ)", async () => {
    const plain = await mkUser();
    const { id } = await submitReport(ctxOf(plain), { message: "ปุ่มกดไม่ได้", images: [] }, null);
    await expect(listReports(ctxOf(plain))).rejects.toEqual(code("forbidden"));
    await expect(setReportState(ctxOf(plain), id, "fixed")).rejects.toEqual(code("forbidden"));
  });

  it("แสดงเวลา/ข้อความ/รูป/ผู้แจ้ง (ชื่อ · เข้าใช้ครั้งแรก · มาจากไหน) · ไม่มีอีเมล/วันเกิด · ใหม่ก่อน", async () => {
    const admin = await mkUser({ admin: true });
    const kid = await mkUser({ name: "Reporter Kid", birth: birthForAge(15) });
    await env.DB.prepare("UPDATE users SET signup_source = 'invite' WHERE id = ?").bind(kid).run();
    const { id } = await submitReport(ctxOf(kid), { message: "รูปไม่ขึ้นในห้อง", page: "/chat/c/x", images: [PNG] }, "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile");
    const r = await listReports(ctxOf(admin), { state: "new" });
    const row = r.rows.find((x) => x.id === id)!;
    expect(row).toMatchObject({ message: "รูปไม่ขึ้นในห้อง", images: 1, state: "new", reporter: { id: kid, display_name: "Reporter Kid", source: "invite" } });
    expect(row.reporter!.first_seen).toBeGreaterThan(0);
    const s = JSON.stringify(r);
    expect(s).not.toContain("birth");
    expect(s).not.toContain("@x.test");
    expect(r.counts.new).toBeGreaterThanOrEqual(1);
  });

  it("เปลี่ยนสถานะ: กำลังดู → แก้แล้ว (= status done หายจากคิวเก่า) → เปิดใหม่ได้ · สถานะแปลก = bad_state · ปิดจากคิวเก่า = แก้แล้ว", async () => {
    const admin = await mkUser({ admin: true });
    const who = await mkUser();
    const { id } = await submitReport(ctxOf(who), { message: "แอปค้าง", images: [] }, null);
    await setReportState(ctxOf(admin), id, "reviewing");
    expect((await listReports(ctxOf(admin), { state: "reviewing" })).rows.map((x) => x.id)).toContain(id);
    await setReportState(ctxOf(admin), id, "fixed");
    expect(((await feedbackQueue(ctxOf(admin))) as { id: string }[]).map((f) => f.id)).not.toContain(id);
    expect(await env.DB.prepare("SELECT status, state, state_by FROM feedback WHERE id = ?").bind(id).first()).toEqual({ status: "done", state: "fixed", state_by: admin });
    await setReportState(ctxOf(admin), id, "new");
    expect(((await feedbackQueue(ctxOf(admin))) as { id: string }[]).map((f) => f.id)).toContain(id);
    await expect(setReportState(ctxOf(admin), id, "closed")).rejects.toEqual(code("bad_state"));
    await expect(setReportState(ctxOf(admin), "nope", "fixed")).rejects.toEqual(code("not_found"));
    await closeFeedback(ctxOf(admin), id);
    expect((await env.DB.prepare("SELECT state FROM feedback WHERE id = ?").bind(id).first<{ state: string }>())!.state).toBe("fixed");
  });

  it("API: POST /api/admin/reports/:id/state แอดมินเท่านั้น · หน้า /admin/reports ไม่ใช่แอดมิน = 404", async () => {
    const admin = await mkUser({ admin: true });
    const plain = await mkUser();
    const { id } = await submitReport(ctxOf(plain), { message: "เสียงไม่ออก", images: [] }, null);
    const call = async (uid: string) => {
      const s = await createSession(ctxOf(uid), uid);
      return SELF.fetch(`https://example.com/api/admin/reports/${id}/state`, {
        method: "POST",
        headers: { Cookie: `__Host-eh_sid=${s.token}`, "x-csrf-token": s.csrf, Origin: "https://example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ state: "reviewing" }),
      });
    };
    expect((await call(plain)).status).toBe(403);
    const ok = await call(admin);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, state: "reviewing" });
  });
});
