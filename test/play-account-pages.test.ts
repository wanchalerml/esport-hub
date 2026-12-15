/** #play-account-pages: ตรวจ UA แอป · ช่องข้อความลบบัญชีมีแค่ th/en (Kelvin/ทนายใส่เอง) · smoke + summary migration */
import { describe, expect, it } from "vitest";
import { ACCOUNT_DELETION_TEXT } from "../src/legal/account-deletion";
import { isArenaApp } from "../src/lib/arena-app";
import smoke from "../scripts/smoke-production.sh?raw";
import deployWf from "../.github/workflows/deploy-production.yml?raw";

describe("#play-account-pages", () => {
  it("isArenaApp: ArenaApp/1 เท่านั้น", () => {
    expect(isArenaApp("Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile ArenaApp/1")).toBe(true);
    expect(isArenaApp("Mozilla/5.0 ArenaApp/1.0.3 (Android)")).toBe(true);
    expect(isArenaApp("Mozilla/5.0 Chrome/131 Mobile")).toBe(false);
    expect(isArenaApp("Mozilla/5.0 ArenaApp/10")).toBe(false);
    expect(isArenaApp("Mozilla/5.0 NotArenaApp/1")).toBe(false);
    expect(isArenaApp(null)).toBe(false);
  });

  it("ช่องข้อความลบบัญชี: th/en เท่านั้น", () => {
    expect(Object.keys(ACCOUNT_DELETION_TEXT).sort()).toEqual(["en", "th"]);
  });

  it("smoke ทุก deploy: /account/delete /privacy /terms ต้อง 200 (ไม่ใช่ = แดง)", () => {
    const s = smoke;
    expect(s).toContain("for p in /chat/account/delete /chat/privacy /chat/terms; do");
    expect(s).toMatch(/ต้องเป็น 200"; fail=1/);
  });

  it("deploy-production: migration ลง Summary + ตรวจ d1_migrations ล่าสุด", () => {
    const w = deployWf;
    expect(w).toContain("### D1 migrations");
    expect(w).toContain("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1");
  });
});
