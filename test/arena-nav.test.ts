/** #arena-nav-chat: nav.js ของ shell (สัญญา #arena-nav v1) · CSP · สคริปต์โหมด Super Apps */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { appModeScript } from "../src/lib/app-mode";
import { navConfig, navScriptOrigin } from "../src/lib/shell-nav";
import { pageCsp, withSecurity } from "../src/server/security";

describe("#arena-nav-chat", () => {
  it("ค่าเริ่ม = app.aaiixz.com/_shell/nav.js · SHELL_NAV_URL https เท่านั้น · SSO เมื่อ key ≥ 32 ไบต์", () => {
    expect(navConfig({})).toEqual({ shell: "https://app.aaiixz.com", navSrc: "https://app.aaiixz.com/_shell/nav.js", earlyCss: "https://app.aaiixz.com/_shell/nav-early.css", tokensCss: "https://app.aaiixz.com/_shell/tokens.css", sso: false });
    expect(navConfig({ SHELL_NAV_URL: "http://evil.example/nav.js" }).navSrc).toBe("https://app.aaiixz.com/_shell/nav.js");
    expect(navConfig({ SHELL_NAV_URL: "https://superapp-preview.example.workers.dev/_shell/nav.js" }).navSrc).toBe(
      "https://superapp-preview.example.workers.dev/_shell/nav.js",
    );
    expect(navConfig({ SHELL_ORIGIN: "https://shell.example" }).navSrc).toBe("https://shell.example/_shell/nav.js");
    expect(navConfig({ SSO_SHARED_KEY: "x".repeat(31) }).sso).toBe(false);
    expect(navConfig({ SSO_SHARED_KEY: "x".repeat(32) }).sso).toBe(true);
    expect(navScriptOrigin({})).toBe("https://app.aaiixz.com");
    // #tokens-css: tokens.css โฟลเดอร์เดียวกับ nav.js → origin เดียวกับที่ CSP style-src อนุญาต
    expect(navConfig({ SHELL_NAV_URL: "https://superapp-preview.example.workers.dev/_shell/nav.js" }).tokensCss).toBe("https://superapp-preview.example.workers.dev/_shell/tokens.css");
    expect(new URL(navConfig({}).tokensCss).origin).toBe(navScriptOrigin({}));
    // #nav-early-css: โฟลเดอร์เดียวกับ nav.js (preview ของ shell ก็ตามไป)
    expect(navConfig({ SHELL_NAV_URL: "https://superapp-preview.example.workers.dev/_shell/nav.js" }).earlyCss).toBe(
      "https://superapp-preview.example.workers.dev/_shell/nav-early.css",
    );
  });

  it("CSP: script จาก shell origin เดียว (ไม่ใช่ทั้ง aaiixz.com / ไม่มี *)", () => {
    const script = pageCsp("https://arena.aaiixz.com", "https://app.aaiixz.com").split("; ").find((d) => d.startsWith("script-src "));
    expect(script).toBe("script-src 'self' 'unsafe-inline' https://app.aaiixz.com");
    const res = withSecurity(new Response("<p>"), { ...env, SITE_URL: "https://arena.aaiixz.com" }, new Request("https://arena.aaiixz.com/home"), "page");
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://app.aaiixz.com");
    expect(csp).not.toMatch(/\*\.aaiixz\.com/);
    // #nav-early-css: style จาก shell origin เดียวกัน
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://app.aaiixz.com;");
  });

  it("สคริปต์โหมด: โหลด nav.js + stub สำรอง · SSO เฉพาะเมื่อเปิด · มี ?error= ไม่วน", () => {
    const on = appModeScript({ shell: "https://app.aaiixz.com", navSrc: "https://app.aaiixz.com/_shell/nav.js", earlyCss: "https://app.aaiixz.com/_shell/nav-early.css", tokensCss: "https://app.aaiixz.com/_shell/tokens.css", sso: true });
    expect(on).toContain('"https://app.aaiixz.com/_shell/nav.js"');
    expect(on).toContain('"/chat/arena-nav-stub.js"');
    expect(on).toContain("/chat/api/auth/sso/start?next=");
    expect(on).toContain('!q.get("error")');
    expect(on).toContain('p==="/chat/login"&&true');
    expect(appModeScript({ shell: "https://app.aaiixz.com", navSrc: "https://app.aaiixz.com/_shell/nav.js", earlyCss: "https://app.aaiixz.com/_shell/nav-early.css", tokensCss: "https://app.aaiixz.com/_shell/tokens.css", sso: false })).toContain('p==="/chat/login"&&false');
    // #arena-top-chat: v2 — บอก nav.js ว่าหน้าเว้นที่เอง · ของจริงยังไม่วาดหัวบน → stub เติม · ?lang= จาก shell
    expect(on).toContain('h.setAttribute("data-arena-nav-aware","")');
    expect(on).toContain('!h.classList.contains("has-arena-top")');
    expect(on).toContain('["th","en","zh-Hans","ko","lo","vi"].indexOf(lg)');
    // #nav-early-css: <link> nav-early.css ใน head ทันทีที่เข้าโหมด (ก่อนวาดหน้า)
    expect(on).toContain('lk.href="https://app.aaiixz.com/_shell/nav-early.css"');
    expect(on.indexOf("nav-early.css")).toBeLessThan(on.indexOf('location.replace("/chat/home")'));
    // #97 webkit: ห้อง (มือถือ) ซ่อนแถบ/หัว shell ตั้งแต่ <head> — ก่อนโหลด nav.js (ไม่รอ useEffect ของหน้าห้อง)
    expect(on).toContain('h.classList.add("arena-nav-hide","arena-top-hide")');
    expect(on.indexOf('h.classList.add("arena-nav-hide","arena-top-hide")')).toBeLessThan(on.indexOf("function load(src)"));
    // ใช้ได้เป็น JS จริง (ไม่พังทั้งหน้า)
    expect(() => new Function(on)).not.toThrow();
  });

  it("stub nav.js เสิร์ฟจาก arena เอง (same-origin)", async () => {
    const r = await SELF.fetch("https://arena.aaiixz.com/arena-nav-stub.js");
    if (r.status === 200) expect(await r.text()).toContain("has-arena-nav");
    else expect([404]).toContain(r.status); // vitest-pool-workers ไม่เสิร์ฟ public/ — E2E ตรวจของจริง
  });
});
