/** #open-source-todo: AGPL-3.0 ข้อ 13 — ผู้ใช้เห็นลิงก์ซอร์สโค้ด · ไม่มีข้อมูลทดสอบ .e2e/ ใน repo */
import { describe, expect, it } from "vitest";
import { SOURCE_URL } from "../src/lib/source";
import gitignore from "../.gitignore?raw";

const pages = import.meta.glob(["../src/app/page.tsx", "../src/app/help/page.tsx", "../src/app/settings/SafetySettings.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("ลิงก์ซอร์สโค้ด (AGPL-3.0 ข้อ 13)", () => {
  it("ชี้ไป repo สาธารณะ", () => expect(SOURCE_URL).toBe("https://github.com/wanchalerml/esport-hub"));
  it("หน้าแรก · ช่วยเหลือ · ตั้งค่า มีลิงก์ Source", () => {
    expect(Object.keys(pages)).toHaveLength(3);
    for (const [f, src] of Object.entries(pages)) expect(src, f).toMatch(/href=\{SOURCE_URL\}[^>]*>\{u\.sourceCode\}/);
  });
  it(".e2e/ อยู่ใน .gitignore", () => expect(gitignore.split("\n")).toContain(".e2e/"));
});
