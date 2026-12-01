/** #esport-logo: โลโก้ arena-icon.svg ในหน้าสำคัญ + alt + อีเมลล็อกอินโหลดรูปจากโดเมนแอปเท่านั้น */
import { describe, expect, it } from "vitest";
import { loginEmailHtml } from "../src/server/auth/email";
import { LOGO_ALT, LOGO_MD, LOGO_SM, LOGO_SRC, logoSrc } from "../src/lib/logo";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("โลโก้ AaiixZ Arena", () => {
  it("โลโก้ธงทัพโรมัน 3 ระดับตามขนาด + alt AaiixZ Arena (#esport-logo-banner)", () => {
    expect([LOGO_SRC, LOGO_MD, LOGO_SM]).toEqual(["/icons/arena-icon.svg", "/icons/arena-icon-md.svg", "/icons/arena-icon-sm.svg"]);
    expect(LOGO_ALT).toBe("AaiixZ Arena");
    expect(logoSrc(16)).toBe(LOGO_SM);
    expect(logoSrc(32)).toBe(LOGO_MD);
    expect(logoSrc(72)).toBe(LOGO_MD);
    expect(logoSrc(96)).toBe(LOGO_SRC);
    const svgs = import.meta.glob("../public/icons/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const [f, s] of Object.entries(svgs)) {
      expect(s, f).not.toMatch(/<image|https?:\/\/(?!www\.w3\.org)/); // วาดเวกเตอร์เอง ไม่มีภาพ/ลิงก์ภายนอก
      expect(new TextEncoder().encode(s).length, f).toBeLessThan(8 * 1024);
    }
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
    expect(imgs).toEqual(["https://arena.aaiixz.com/icons/logo-email.png"]);
    expect(html).toContain('alt="AaiixZ Arena"');
    expect(html).not.toMatch(/https?:\/\/(?!arena\.aaiixz\.com)[a-z]/i);
    expect(html).toContain("token=a&amp;b=&quot;x&quot;");
  });
});
