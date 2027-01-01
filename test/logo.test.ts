/** #esport-logo / #esport-logo-rrevx / #arena-logo-v3-chat / #chat-logo: โลโก้ arena-icon.svg ในหน้าสำคัญ + alt + อีเมลล็อกอินโหลดรูปจากโดเมนแอปเท่านั้น */
import { THEME_COLOR } from "../src/lib/look";
import { describe, expect, it } from "vitest";
import { loginEmailHtml } from "../src/server/auth/email";
import { LOGO_ALT, LOGO_MARK_SRC, LOGO_SRC, logoSrc } from "../src/lib/logo";
import { ICON_V, iconUrl } from "../src/lib/icon-version";

const src = import.meta.glob(["../src/app/**/*.tsx", "../src/components/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const code = import.meta.glob(["../src/**/*.ts", "../src/app/globals.css", "../public/sw.js", "../scripts/*.{py,mjs}"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const svgs = import.meta.glob("../public/icons/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("โลโก้ AaiixZ Chat", () => {
  it("โลโก้ A นำทาง ชุดกลาง (#chat-logo): ไฟล์ตรงกับ arena-superapp #126 (49a35a94) ทุกไบต์ + ?v= + alt AaiixZ Chat", async () => {
    expect(ICON_V).toMatch(/^[0-9a-f]{8}$/);
    expect(LOGO_SRC).toBe(`/chat/icons/arena-icon.svg?v=${ICON_V}`);
    // #ui-refresh-chat: หัว/แถบ/หน้าเข้าสู่ระบบ = ตัว A ล้วน ไม่มีกล่อง navy · หน้าติดตั้ง = ไอคอนแอปในกล่อง
    expect(LOGO_MARK_SRC).toBe(`/chat/icons/arena-mark.svg?v=${ICON_V}`);
    expect(logoSrc()).toBe(LOGO_MARK_SRC);
    expect(logoSrc(true)).toBe(LOGO_SRC);
    expect(LOGO_ALT).toBe("AaiixZ Chat");
    const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    // = public/_shell/icon.svg (= brand/aaiixz/AppIcons/aaiixz-icon.svg) และ arena-mark.svg (= brand/aaiixz/Logos/aaiixz-mark.svg)
    // ของ wanchalerml/arena-superapp (#aaiixz-logo PR #126 claude/aaiixz-logo 49a35a94) · ห้ามวาดใหม่/แก้เอง
    expect(await sha(svgs["../public/icons/arena-icon.svg"])).toBe("3cc9aee7e3d0c7b34eade5ab256d51bc375a24eac3d8384e37da764d6d6fdf00");
    expect(await sha(svgs["../public/icons/arena-mark.svg"])).toBe("3d532ab2b2025b78713b5a6609fe37918bc3a9c74630135c8438094ed978d3e5");
    for (const [f, s] of Object.entries(svgs)) {
      expect(s, f).not.toMatch(/<image|https?:\/\/(?!www\.w3\.org)/); // ไม่มีภาพ/ลิงก์ภายนอก
      expect(s, f).toMatch(/#1E4DD4[\s\S]*#119BCC[\s\S]*#6ED78B/); // gradient โลโก้ AaiixZ
    }
  });

  it("ไม่เหลือโลโก้ธงทัพโรมัน: ไฟล์เดิมถูกลบ · ไม่มีการอ้างถึงในโค้ด/สคริปต์ · สี manifest/แถบ = navy", () => {
    expect(Object.keys(svgs).sort()).toEqual(["../public/icons/arena-icon.svg", "../public/icons/arena-mark.svg"]);
    const all = { ...src, ...code };
    for (const [f, s] of Object.entries(all)) {
      expect(s, f).not.toMatch(/arena-icon-(sm|md|maskable)\.svg|make-logo|ธงทัพ|#esport-logo-banner|#6d4aff|#0e1016/i);
    }
    expect(code["../src/app/manifest.webmanifest/route.ts"]).toMatch(/background_color: "#0A1020",\s*theme_color: "#0A1020"/);
    // #ui-refresh-chat: แถบสถานะของเครื่อง = สีหัวเว็บ (ขาว · #chat-light) · หัวขาวต้องใช้ตัวหนังสือสถานะสีเข้มบน iOS
    expect(THEME_COLOR.light).toBe("#FFFFFF"); // theme-color ตั้งจาก LOOK_SCRIPT
    expect(src["../src/app/layout.tsx"]).toContain('statusBarStyle: "default"');
    expect(code["../public/sw.js"]).toContain('badge: B + "/icons/badge-96.png?v=" + ICON_V');
    expect(code["../public/sw.js"]).toContain(`const ICON_V = "${ICON_V}";`); // make-icons.py เขียนค่าเดียวกัน
    expect(code["../public/sw.js"]).toContain('const STATIC = "static-v2"');
  });

  it("อยู่ใน / · /login · /onboarding · /help · header แอป · ปุ่ม/หน้าติดตั้ง", () => {
    for (const f of ["app/page.tsx", "app/onboarding/page.tsx", "app/help/page.tsx", "components/Header.tsx", "components/AppShell.tsx"]) {
      expect(src[`../src/${f}`], f).toMatch(/<Logo\b/);
    }
    expect(src["../src/app/login/page.tsx"]).toMatch(/<Header \/>/); // โลโก้ของหน้าเข้าสู่ระบบอยู่ที่หัว (Header) · กลางการ์ด = ภาพต้อนรับ
    const install = src["../src/components/Install.tsx"];
    expect(install.match(/<Logo\b[^>]* app \/>/g)?.length).toBe(3); // แถบ /home · แผ่นคำแนะนำ · แถวตั้งค่า
    expect(install).not.toContain("icon-192.png");
  });

  it("อีเมลล็อกอิน: รูปโลโก้จาก origin ของแอปเท่านั้น · มี alt · escape ลิงก์", () => {
    const html = loginEmailHtml("https://arena.aaiixz.com/api/auth/email/verify?token=a&b=\"x\"", "https://arena.aaiixz.com");
    const imgs = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    expect(imgs).toEqual([`https://arena.aaiixz.com/chat/icons/logo-email.png?v=${ICON_V}`]);
    expect(html).toContain('alt="AaiixZ Chat"');
    expect(html).not.toMatch(/https?:\/\/(?!arena\.aaiixz\.com)[a-z]/i);
    expect(html).toContain("token=a&amp;b=&quot;x&quot;");
  });

  it("ทุกลิงก์ไอคอนต่อ ?v= (โลโก้ใหม่ = URL ใหม่ · ไม่ค้างแคช favicon/หน้าจอหลัก)", () => {
    expect(iconUrl("/chat/icons/icon-192.png")).toBe(`/chat/icons/icon-192.png?v=${ICON_V}`);
    for (const [f, s] of Object.entries({ ...src, ...code })) {
      if (f.endsWith(".py") || f.endsWith("icon-version.ts")) continue;
      // "/icons/xxx.png" ตรง ๆ ที่ไม่ผ่าน iconUrl() / ICON_V = ลืม bust
      for (const m of s.matchAll(/(?<!iconUrl\()["'`][^"'`]*\/icons\/[\w.-]+\.(png|svg|ico)(["'`?])/g)) {
        expect(m[2], `${f}: ${m[0]}`).toBe("?");
      }
      expect(s, f).not.toMatch(/["'`]\/chat\/favicon\.ico["'`]\s*[,}]/);
    }
  });
});
