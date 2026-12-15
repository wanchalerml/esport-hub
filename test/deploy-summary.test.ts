import { describe, expect, it } from "vitest";
import deployWf from "../.github/workflows/deploy-production.yml?raw";
import ciWf from "../.github/workflows/ci.yml?raw";
import sh from "../scripts/deploy-summary.sh?raw";
import migrate from "../scripts/d1-migrate.sh?raw";
import smoke from "../scripts/smoke-production.sh?raw";

/** #deploy-summary-api: ผล deploy อ่านผ่าน gh api ได้ (commit status + check-run "deploy-summary") · ห้ามทำให้ deploy แดง */
describe("#deploy-summary-api", () => {
  it("ขั้นสุดท้ายรันเสมอ + continue-on-error + สิทธิ์ statuses/checks write", () => {
    const step = deployWf.slice(deployWf.indexOf("- name: สรุป deploy ลง commit status / check-run"));
    expect(step).toContain("if: always()");
    expect(step).toContain("continue-on-error: true");
    expect(step).toContain("JOB_STATUS: ${{ job.status }}");
    expect(step).toContain("run: bash scripts/deploy-summary.sh");
    expect(deployWf).toMatch(/permissions:\n\s+contents: read\n\s+pull-requests: read\n\s+statuses: write\n\s+checks: write/);
  });

  it("ค่าส่งต่อจากขั้นก่อนผ่าน GITHUB_ENV (d1 / version / rollback / หน้า Play)", () => {
    expect(migrate).toContain("DS_D1=%s\\nDS_LAST=%s");
    expect(deployWf).toContain('echo "DS_RB=$v" >> "$GITHUB_ENV"');
    expect(deployWf).toContain('echo "DS_VER=$v" >> "$GITHUB_ENV"');
    expect(smoke).toContain('echo "DS_PLAY=$play/3"');
  });

  it("สคริปต์: context deploy-summary · ≤140 ตัว · exit 0 เสมอ · ไม่อ่าน secret", () => {
    expect(sh).toContain("context=deploy-summary");
    expect(sh).toContain("desc=${desc:0:140}");
    expect(sh.trimEnd().endsWith("exit 0")).toBe(true);
    expect(sh).not.toMatch(/secrets\.|API_TOKEN|REPORT_DEPLOY_KEY/);
    expect(ciWf).toContain("bash scripts/deploy-summary.test.sh");
  });
});
