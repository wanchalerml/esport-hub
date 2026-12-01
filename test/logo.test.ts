/** #esport-logo: โลโก้ arena-icon.svg ในหน้าสำคัญ + alt + อีเมลล็อกอินโหลดรูปจากโดเมนแอปเท่านั้น */
import { describe, expect, it } from "vitest";
import { loginEmailHtml } from "../src/server/auth/email";
import { LOGO_ALT, LOGO_SRC } from "../src/lib/logo";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("โลโก้ AaiixZ Arena", () => {
  it("ใช้ไฟล์เดียว public/icons/arena-icon.svg + alt AaiixZ Arena", () => {
    expect(LOGO_SRC).toBe("/icons/arena-icon.svg");
    expect(LOGO_ALT).toBe("AaiixZ Arena");
  });

  it("อยู่ใน / · /login · /onboarding · /help · header แอป · ปุ่ม/หน้าติดตั้ง", () => {
    for (const f of ["app/page.tsx", "app/login/page.tsx", "app/onboarding/page.tsx", "app/help/page.tsx", "components/Header.tsx", "components/AppShell.tsx"]) {
      expect(src[`../src/${f}`], f).toMatch(/<Logo\b/);
    }
    const install = src["../src/components/Install.tsx"];
    expect(install.match(/<Logo\b/g)?.length).toBe(3); // แถบ /home · แผ่นคำแนะนำ · แถวตั้งค่า
    expect(install).not.toContain("icon-192.png");
  });

  it("อีเมลล็อกอิน: รูปโลโก้จาก origin ของแอปเท่านั้น · มี alt · escape ลิงก์", () => {
    const html = loginEmailHtml("https://arena.aaiixz.com/api/auth/email/verify?token=a&b=\"x\"", "https://arena.aaiixz.com");
    const imgs = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    expect(imgs).toEqual(["https://arena.aaiixz.com/icons/icon-192.png"]);
    expect(html).toContain('alt="AaiixZ Arena"');
    expect(html).not.toMatch(/https?:\/\/(?!arena\.aaiixz\.com)[a-z]/i);
    expect(html).toContain("token=a&amp;b=&quot;x&quot;");
  });
});
