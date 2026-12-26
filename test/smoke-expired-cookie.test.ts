/** #smoke-expired-cookie (แผน v48): โครงหมวด smoke cookie หมดอายุ · พฤติกรรมจริงทดสอบใน e2e/smoke-expired-cookie.e2e.ts (เซิร์ฟเวอร์จำลอง) */
import { describe, expect, it } from "vitest";
import smoke from "../scripts/smoke-production.sh?raw";

const sec = smoke.slice(smoke.indexOf("# #smoke-expired-cookie"), smoke.indexOf("# #login-307-guard"));

describe("#smoke-expired-cookie", () => {
  it("อยู่นอกช่วง #login-307-guard → #smoke-hsts (ช่วงนั้นห้ามมี cookie)", () => {
    expect(smoke.indexOf("# #smoke-expired-cookie")).toBeGreaterThan(-1);
    expect(smoke.indexOf("# #smoke-expired-cookie")).toBeLessThan(smoke.indexOf("# #login-307-guard"));
    const guard = smoke.slice(smoke.indexOf("# #login-307-guard"), smoke.indexOf("# #smoke-hsts"));
    expect(guard).not.toContain("__Host-eh_sid");
  });
  it("cookie ปลอมค่าคงที่ (ไม่อ่านจาก env/secret) · GET /chat/home ไม่ตาม redirect", () => {
    expect(sec).toContain('FAKE_SID="smoke-expired-cookie-fake-not-a-session"');
    expect(sec).toContain('-H "Cookie: __Host-eh_sid=$FAKE_SID" "$BASE/chat/home"');
    expect(sec).not.toMatch(/curl[^\n]*(-L\b|--location|-I\b|--head)/);
    expect(sec).not.toMatch(/secrets\.|\$\{?[A-Z_]*(TOKEN|SECRET|KEY)/);
  });
  it("ผ่าน = 200 + แท็ก meta id=__next-page-redirect ไป /chat/login · ไม่ผ่าน = fail=1 · rollback = เตือน", () => {
    expect(sec).toContain('[ "$xc_code" = 200 ] && [ "$xc_to" = /chat/login ]');
    expect(sec).toContain('id="__next-page-redirect"');
    expect(sec).toMatch(/if \[ "\$\{SMOKE_MODE:-\}" = rollback \]; then say "[^"]*⚠️[^"]*"; else fail=1; fi/);
  });
  it("ไม่พิมพ์เนื้อหน้าลงสรุป (เก็บใน temp file แล้วลบ)", () => {
    expect(sec).toContain('rm -f "$xc_hdr" "$xc_body"');
    expect(sec).not.toMatch(/say "[^"]*\$\(cat|say "[^"]*\$xc_body|say "[^"]*\$xc_tag/);
  });
});
