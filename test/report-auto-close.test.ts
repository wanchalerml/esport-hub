/** #report-auto-close (superapp-81): "Fixes report #<id>" ใน PR → deploy + smoke ผ่าน → ปิดเรื่อง + แจ้งผู้แจ้ง · ซ้ำไม่แจ้งซ้ำ · key ผิด = 401 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { submitReport } from "../src/server/services/report-problem";
import { closeByDeploy, deployKeyOk, parseFixesRefs, reportNotFixed } from "../src/server/services/report-reply";
import { mySupport } from "../src/server/services/support";
import { ctxOf, mkUser } from "./helpers";

type M = { role: string; content: string; report?: { id: string; kind: string | null } };
const KEY = "deploy-test-key-not-a-real-secret-0123456789";

describe("#report-auto-close", () => {
  it("parseFixesRefs: Fixes/Fixed/Fix report #id (เต็มหรือ ≥ 8 ตัว) · ไม่สนตัวพิมพ์ · ไม่ซ้ำ · สั้นกว่า 8 = ไม่นับ", () => {
    const id = "0f1e2d3c-4b5a-4968-8776-655443322110";
    expect(parseFixesRefs(`fix voice\n\nFixes report #${id}\nfixed REPORT #ABCDEF12 · Fix report #abcdef12 · fixes report #abc12`)).toEqual([id, "abcdef12"]);
    expect(parseFixesRefs("Fixes #12 · report #0f1e2d3c")).toEqual([]);
  });

  it("deploy ผ่าน → แก้แล้ว + fixed_deploy + ข้อความแก้แล้ว (ภาษาผู้แจ้ง) พร้อมปุ่ม · รอบถัดไปไม่แจ้งซ้ำ · ยังไม่ได้แล้ว deploy ใหม่ = ปิด + แจ้งอีกครั้ง", async () => {
    const who = await mkUser();
    await env.DB.prepare("UPDATE profiles SET ui_locale = 'en' WHERE id = ?").bind(who).run();
    const { id } = await submitReport(ctxOf(who), { message: "call drops", images: [] }, null);
    const sys = ctxOf(null);
    await expect(closeByDeploy(sys, { text: "x", ref: "bad ref with space" })).rejects.toEqual(expect.objectContaining({ code: "invalid_ref" }));
    const r1 = await closeByDeploy(sys, { text: `PR #200 fix calls\nFixes report #${id.slice(0, 8)}\nFixes report #ffffffff`, ref: "pr#200@abc1234" });
    expect(r1).toEqual({ closed: [id], skipped: [], missing: ["ffffffff"] });
    expect(await env.DB.prepare("SELECT state, status, fixed_deploy, outcome, fixed_notice_at IS NOT NULL AS n FROM feedback WHERE id = ?").bind(id).first()).toEqual({ state: "fixed", status: "done", fixed_deploy: "pr#200@abc1234", outcome: null, n: 1 });
    const team = ((await mySupport(ctxOf(who))).messages as M[]).filter((m) => m.report?.id === id);
    expect(team).toHaveLength(1);
    expect(team[0]).toMatchObject({ role: "admin", report: { id, kind: "fixed" } });
    expect(team[0].content).toMatch(/fixed the problem/);
    // deploy ซ้ำ (เช่น push ถัดไปมีข้อความเดิม) = ไม่แจ้งซ้ำ
    expect(await closeByDeploy(sys, { text: `Fixes report #${id}`, ref: "abc9999" })).toEqual({ closed: [], skipped: [id], missing: [] });
    // ผู้ใช้กดยังไม่ได้ → เปิดกลับ → deploy แก้รอบใหม่ = ปิด + แจ้งอีกครั้ง
    await reportNotFixed(ctxOf(who), id, { note: null, images: [] });
    expect((await closeByDeploy(sys, { text: `Fixes report #${id}`, ref: "def5678" })).closed).toEqual([id]);
    expect(((await mySupport(ctxOf(who))).messages as M[]).filter((m) => m.report?.kind === "fixed")).toHaveLength(2);
  });

  it("key: ไม่ตั้ง/สั้น/ผิด = ปฏิเสธ · route ไม่มี key = 401 (ไม่ใช่ CSRF 403)", async () => {
    expect(await deployKeyOk({ ...env, REPORT_DEPLOY_KEY: undefined } as never, `Bearer ${KEY}`)).toBe(false);
    expect(await deployKeyOk({ ...env, REPORT_DEPLOY_KEY: "short" } as never, "Bearer short")).toBe(false);
    expect(await deployKeyOk({ ...env, REPORT_DEPLOY_KEY: KEY } as never, "Bearer wrong")).toBe(false);
    expect(await deployKeyOk({ ...env, REPORT_DEPLOY_KEY: KEY } as never, `Bearer ${KEY}`)).toBe(true);
    const r = await SELF.fetch("https://example.com/api/internal/reports/deployed", { method: "POST", body: JSON.stringify({ text: "Fixes report #abcdef12", ref: "x" }) });
    expect(r.status).toBe(401);
  });
});
