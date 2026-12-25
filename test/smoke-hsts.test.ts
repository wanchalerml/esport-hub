/** #smoke-hsts (Kelvin ac5 25 ธ.ค.): smoke production จับได้ถ้า HSTS/X-Frame-Options หลุด · หลัง rollback เตือนอย่างเดียว */
import { describe, expect, it } from "vitest";
import smoke from "../scripts/smoke-production.sh?raw";
import rollbackWf from "../.github/workflows/rollback-production.yml?raw";
import deployWf from "../.github/workflows/deploy-production.yml?raw";

const section = smoke.slice(smoke.indexOf("# #smoke-hsts"), smoke.indexOf('say "### Smoke ข้อความเสียง"'));

describe("#smoke-hsts", () => {
  it("ตรวจ / (308) · /chat · /chat/home · /chat/api/zones บน arena + /chat/home บนโดเมนแอป ด้วย GET", () => {
    for (const u of ['"$BASE/"', '"$BASE/chat"', '"$BASE/chat/home"', '"$BASE/chat/api/zones"', '"$APP_BASE/chat/home"']) expect(section).toContain(u);
    expect(section).toContain('APP_BASE="${APP_BASE:-https://app.aaiixz.com}"');
    expect(section).not.toMatch(/curl[^\n]*(-I\b|--head)/); // HEAD ตอบ 404
    expect(section).toContain('!= 308');
  });
  it("HSTS = max-age=86400 พอดี (ค่าอื่น/includeSubDomains/preload = ไม่ผ่าน) · X-Frame-Options = DENY", () => {
    expect(section).toContain('[ "$sts" = "max-age=86400" ]');
    expect(section).toContain('[ "$xfo" = "DENY" ]');
  });
  it("ไม่ผ่าน = fail=1 · SMOKE_MODE=rollback = เตือนอย่างเดียว", () => {
    expect(section).toMatch(/if \[ "\$\{SMOKE_MODE:-\}" = rollback \]; then say "[^"]*⚠️[^"]*"; else fail=1; fi/);
  });
  it("rollback workflow ส่ง SMOKE_MODE=rollback · deploy ไม่ส่ง (แดงจริง) · ไม่มี job ใหม่", () => {
    expect(rollbackWf).toMatch(/Smoke หลัง rollback[\s\S]*?SMOKE_MODE: rollback[\s\S]*?smoke-production\.sh/);
    expect(deployWf).not.toContain("SMOKE_MODE");
  });
});

// #smoke-http: http:// ต้องเด้ง 301/308 ไป https://arena.aaiixz.com/ · ไม่ตรง = แดงเสมอ (รวม rollback)
describe("#smoke-http", () => {
  const http = smoke.slice(smoke.indexOf("# #smoke-http"), smoke.indexOf('say "### Smoke ข้อความเสียง"'));
  it("GET http://arena.aaiixz.com/chat/home ไม่ตาม redirect · 301|308 · location ขึ้นต้น https://arena.aaiixz.com/", () => {
    expect(http).toContain('HTTP_URL="${HTTP_URL:-http://arena.aaiixz.com/chat/home}"');
    expect(http).toContain('HTTPS_PREFIX="${HTTPS_PREFIX:-https://arena.aaiixz.com/}"');
    expect(http).not.toMatch(/curl[^\n]*(-L\b|--location|-I\b|--head)/);
    expect(http).toContain("301|308) ok_code=1");
    expect(http).toContain('"${loc#"$HTTPS_PREFIX"}" != "$loc"');
  });
  it("ไม่ผ่าน = fail=1 ไม่ขึ้นกับ SMOKE_MODE (rollback ก็แดง)", () => {
    expect(http).toContain("fail=1");
    expect(http).not.toContain("SMOKE_MODE");
  });
});
