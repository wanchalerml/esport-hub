/** #e2e-split: e2e แยกงานตามเบราว์เซอร์ — ห้ามมีเบราว์เซอร์หรือ @budget หลุดหาย · งานสรุป "e2e" ต้องแดงเมื่องานย่อยไม่เขียว */
import { expect, it } from "vitest";
import ci from "../.github/workflows/ci.yml?raw";
import config from "../playwright.config.ts?raw";

const jobs = [...ci.matchAll(/\{ browser: (\w+), project: (\w+) \}/g)].map((m) => [m[1], m[2]]);

it("3 เบราว์เซอร์ครบ · budget รันครั้งเดียวโดยพา chromium ไปด้วย", () => {
  expect(jobs).toEqual([["chromium", "budget"], ["webkit", "webkit"], ["firefox", "firefox"]]);
  const projects = [...config.matchAll(/\{ name: "(\w+)"/g)].map((m) => m[1]);
  expect([...new Set(jobs.flat())].sort()).toEqual([...projects].sort());
  expect(config).toContain('dependencies: process.env.E2E_BROWSER ? [process.env.E2E_BROWSER] : ["chromium", "webkit", "firefox"]');
});

it("งานสรุป e2e: รันเสมอ และผ่านเฉพาะ success (ไม่ใช่ failure/cancelled/skipped)", () => {
  const sum = ci.slice(ci.indexOf("\n  e2e:"));
  expect(sum).toContain("needs: [e2e-browser]");
  expect(sum).toContain("if: always()");
  expect(sum).toContain('test "$RESULT" = success');
  expect(sum).toContain("needs.e2e-browser.result");
});
