/** #esport-logo / #esport-logo-rrevx: โลโก้ arena-icon.svg ในหน้าสำคัญ + alt + อีเมลล็อกอินโหลดรูปจากโดเมนแอปเท่านั้น */
import { describe, expect, it } from "vitest";
import { loginEmailHtml } from "../src/server/auth/email";
import { LOGO_ALT, LOGO_SRC, logoSrc } from "../src/lib/logo";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const code = import.meta.glob(["../src/**/*.ts", "../src/app/globals.css", "../public/sw.js", "../scripts/*.{py,mjs}"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const svgs = import.meta.glob("../public/icons/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("โลโก้ AaiixZ Arena", () => {
  it("โลโก้ A ธีม RRevX ชุดกลาง (#esport-logo-rrevx): ไฟล์ตรงกับ arena-superapp aa02bd4 ทุกไบต์ + alt AaiixZ Arena", async () => {
    expect(LOGO_SRC).toBe("/chat/icons/arena-icon.svg");
    expect(logoSrc()).toBe(LOGO_SRC); // เวกเตอร์ไฟล์เดียว คมทุกขนาด
    expect(LOGO_ALT).toBe("AaiixZ Arena");
    const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    // = public/_shell/icon.svg และ arena-mark.svg ของ wanchalerml/arena-superapp (claude/superapp-theme-rrevx aa02bd4) · ห้ามวาดใหม่/แก้เอง
    expect(await sha(svgs["../public/icons/arena-icon.svg"])).toBe("d7e6ecb77d6ca0a9c6ae90aca06d2af8f172fb261c937699d7f6fd842ba29491");
    expect(await sha(svgs["../public/icons/arena-mark.svg"])).toBe("83d1f00c4a5a4ea0c994271a611c7a30825f519c749fc275909b9bc4e423ac4f");
    for (const [f, s] of Object.entries(svgs)) {
      expect(s, f).not.toMatch(/<image|https?:\/\/(?!www\.w3\.org)/); // ไม่มีภาพ/ลิงก์ภายนอก
      expect(s, f).toMatch(/#22D3EE[\s\S]*#7DF0C0[\s\S]*#A3E635/); // gradient แบรนด์
    }
  });

  it("ไม่เหลือโลโก้ธงทัพโรมัน: ไฟล์เดิมถูกลบ · ไม่มีการอ้างถึงในโค้ด/สคริปต์ · สี manifest/แถบ = navy", () => {
    expect(Object.keys(svgs).sort()).toEqual(["../public/icons/arena-icon.svg", "../public/icons/arena-mark.svg"]);
    const all = { ...src, ...code };
    for (const [f, s] of Object.entries(all)) {
      expect(s, f).not.toMatch(/arena-icon-(sm|md|maskable)\.svg|make-logo|ธงทัพ|#esport-logo-banner|#6d4aff|#0e1016/i);
    }
    expect(code["../src/app/manifest.webmanifest/route.ts"]).toMatch(/background_color: "#0A1020",\s*theme_color: "#0A1020"/);
    expect(src["../src/app/layout.tsx"]).toContain('themeColor: "#0A1020"');
    expect(code["../public/sw.js"]).toContain('badge: B + "/icons/badge-96.png"');
    expect(code["../public/sw.js"]).toContain('const STATIC = "static-v2"');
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
    expect(imgs).toEqual(["https://arena.aaiixz.com/chat/icons/logo-email.png"]);
    expect(html).toContain('alt="AaiixZ Arena"');
    expect(html).not.toMatch(/https?:\/\/(?!arena\.aaiixz\.com)[a-z]/i);
    expect(html).toContain("token=a&amp;b=&quot;x&quot;");
  });
});
