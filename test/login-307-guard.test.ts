/**
 * #login-307-guard (แผน v47 · ต่อจาก #180): หน้าที่มี loading.tsx (stream ก่อน requirePage) ต้องอยู่ใน LOGIN_GATED ของ worker.ts
 * ไม่งั้นไม่มี cookie = 200 + meta เด้ง (ไม่ใช่ 307) → ลืมเพิ่ม = แดง · smoke เช็ก /chat/home = 307 ไป login
 */
import { describe, expect, it } from "vitest";
import worker from "../worker.ts?raw";
import smoke from "../scripts/smoke-production.sh?raw";

const raw = (g: Record<string, unknown>) => g as Record<string, string>;
const loadings = Object.keys(import.meta.glob("../src/app/**/loading.tsx", { query: "?raw", import: "default", eager: true }));
const pages = raw(import.meta.glob("../src/app/**/page.tsx", { query: "?raw", import: "default", eager: true }));

const gated = (() => {
  const m = worker.match(/const LOGIN_GATED = \/(.+)\/;\n/);
  if (!m) throw new Error("ไม่พบ LOGIN_GATED ใน worker.ts");
  return new RegExp(m[1]);
})();

/** ../src/app/settings/[section]/page.tsx → /settings/x (กลุ่ม (x) ไม่นับใน URL) */
const urlOf = (file: string) =>
  "/" +
  file
    .replace(/^\.\.\/src\/app\/?/, "")
    .replace(/\/?page\.tsx$/, "")
    .split("/")
    .filter((s) => s && !/^\(.*\)$/.test(s))
    .map((s) => (/^\[.*\]$/.test(s) ? "x" : s))
    .join("/");

describe("#login-307-guard", () => {
  it("มี loading.tsx อยู่จริง (ชุดเดิม: home timeline friends settings c/[room])", () => {
    expect(loadings.length).toBeGreaterThanOrEqual(5);
  });

  it("ทุกหน้าใต้โฟลเดอร์ที่มี loading.tsx และเรียก requirePage = อยู่ใน LOGIN_GATED", () => {
    const covered: string[] = [];
    const missing: string[] = [];
    for (const l of loadings) {
      const dir = l.replace(/loading\.tsx$/, "");
      for (const [file, src] of Object.entries(pages)) {
        if (!file.startsWith(dir) || !/\brequirePage\(/.test(src)) continue;
        const u = urlOf(file);
        (gated.test(u) ? covered : missing).push(u);
      }
    }
    expect(missing, `เพิ่มใน LOGIN_GATED (worker.ts): ${missing.join(" ")}`).toEqual([]);
    expect(covered).toEqual(expect.arrayContaining(["/home", "/timeline", "/timeline/new", "/friends", "/friends/add", "/settings", "/settings/x", "/c/x"]));
  });

  it("ตัวตรวจจับได้จริง: path ที่ไม่อยู่ในชุด = ไม่ผ่าน", () => {
    expect(gated.test("/help")).toBe(false);
    expect(gated.test("/login")).toBe(false);
    expect(gated.test("/new-page")).toBe(false);
    expect(urlOf("../src/app/c/[room]/page.tsx")).toBe("/c/x");
    expect(urlOf("../src/app/(grp)/home/page.tsx")).toBe("/home");
  });

  const sec = smoke.slice(smoke.indexOf("# #login-307-guard"), smoke.indexOf("# #smoke-hsts"));
  it("smoke: GET $BASE/chat/home ไม่ตาม redirect · ต้อง 307 ไป /chat/login?next=%2Fhome", () => {
    expect(sec).toContain('"$BASE/chat/home"');
    expect(sec).not.toMatch(/curl[^\n]*(-L\b|--location|-I\b|--head|-b\b|--cookie)/);
    expect(sec).toContain('[ "$code" = 307 ]');
    expect(sec).toContain('"/chat/login?next=%2Fhome"|"$BASE/chat/login?next=%2Fhome"');
  });
  it("smoke: ไม่ผ่าน = fail=1 · SMOKE_MODE=rollback = เตือนอย่างเดียว", () => {
    expect(sec).toMatch(/if \[ "\$\{SMOKE_MODE:-\}" = rollback \]; then say "[^"]*⚠️[^"]*"; else fail=1; fi/);
  });
});
