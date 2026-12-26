/**
 * #smoke-expired-cookie (แผน v48): รันหมวดใหม่ของ scripts/smoke-production.sh จริงด้วย bash กับเซิร์ฟเวอร์จำลอง
 * 200+แท็กถูก · 200 ไม่มีแท็ก (มีแต่ข้อความ escape) · 200+แท็กไปที่อื่น · 500 · 307 — ทั้งโหมด deploy และ rollback
 * ไม่ใช้เบราว์เซอร์ (รันครั้งเดียวในโปรเจกต์ chromium) · ไม่ยิงเว็บจริง
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const BODY_MARK = "PAGE-BODY-SHOULD-NOT-BE-PRINTED";
const html = (head: string) => `<!DOCTYPE html><html><head>${head}</head><body><p>${BODY_MARK}</p></body></html>`;
const TAG = '<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=/chat/login?next=%2Fhome"/>';
const CASES = {
  ok: { status: 200, body: html(TAG) },
  noTag: { status: 200, body: html('<span>&lt;meta id=&quot;__next-page-redirect&quot; content=&quot;1;url=/chat/login&quot;&gt; NEXT_REDIRECT /chat/login</span>') },
  otherDest: { status: 200, body: html('<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=/chat/onboarding"/>') },
  err500: { status: 500, body: "boom" },
  r307: { status: 307, body: "", location: "/chat/login?next=%2Fhome" },
} as const;
type Name = keyof typeof CASES;

const script = readFileSync("scripts/smoke-production.sh", "utf8");
const section = script.slice(script.indexOf("# #smoke-expired-cookie"), script.indexOf("# #login-307-guard"));
let server: Server;
let port = 0;
const seen: { path: string; cookie: string }[] = [];

test.beforeAll(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "สคริปต์ bash ไม่ขึ้นกับเบราว์เซอร์ — รันครั้งเดียว");
  server = createServer((req, res) => {
    const [, name, ...rest] = (req.url ?? "").split("/");
    seen.push({ path: "/" + rest.join("/"), cookie: req.headers.cookie ?? "" });
    const c = CASES[name as Name];
    if (!c) return res.writeHead(404).end();
    res.writeHead(c.status, { "Content-Type": "text/html; charset=utf-8", ...("location" in c ? { Location: c.location } : {}) }).end(c.body);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  port = (server.address() as AddressInfo).port;
});
test.afterAll(async () => server && new Promise<void>((ok) => server.close(() => ok())));

// async: เซิร์ฟเวอร์จำลองอยู่ในโปรเซสนี้ (execFileSync จะบล็อกจนตอบไม่ได้)
async function run(name: Name, mode: "" | "rollback") {
  const { stdout: out } = await promisify(execFile)("bash", ["-c", `set -uo pipefail; SUM=/dev/null; fail=0; say() { echo "$1"; }\n${section}\necho "fail=$fail"`], {
    // เซิร์ฟเวอร์จำลองอยู่ในเครื่อง → ไม่ผ่าน proxy ของเครื่องที่รัน
    env: { ...process.env, BASE: `http://127.0.0.1:${port}/${name}`, SMOKE_MODE: mode, no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1" },
    encoding: "utf8",
  });
  return { out, fail: out.trim().split("\n").at(-1) };
}

test("หมวดอยู่นอกช่วงที่ test ของ #login-307-guard ตรวจ และมีครบ", () => {
  expect(section).toContain("FAKE_SID=");
  expect(script.indexOf("# #smoke-expired-cookie")).toBeLessThan(script.indexOf("# #login-307-guard"));
});

for (const mode of ["", "rollback"] as const) {
  test(`เซิร์ฟเวอร์จำลอง 5 แบบ · โหมด ${mode || "deploy"}`, async () => {
    const r = {} as Record<Name, Awaited<ReturnType<typeof run>>>;
    for (const n of Object.keys(CASES) as Name[]) r[n] = await run(n, mode);
    // ผ่าน: 200 + meta ไป /chat/login
    expect(r.ok.fail).toBe("fail=0");
    expect(r.ok.out).toContain("200 + meta ไป /chat/login ✅");
    // ไม่ผ่าน: deploy = แดง · rollback = เตือน
    for (const n of ["noTag", "otherDest", "err500", "r307"] as const) {
      expect(r[n].out, n).toContain("❌");
      expect(r[n].fail, n).toBe(mode === "rollback" ? "fail=0" : "fail=1");
      if (mode === "rollback") expect(r[n].out, n).toContain("⚠️ หลัง rollback");
    }
    expect(r.noTag.out).toContain("200 แต่ไม่มีแท็ก");
    expect(r.otherDest.out).toContain("ปลายทาง '/chat/onboarding'");
    expect(r.err500.out).toContain("สถานะ 500");
    expect(r.r307.out).toContain("สถานะ 307 location /chat/login");
    // ไม่พิมพ์เนื้อหน้า
    for (const n of Object.keys(r) as Name[]) expect(r[n].out, n).not.toContain(BODY_MARK);
  });
}

test("ส่ง cookie ปลอมค่าคงที่ไปที่ /chat/home · ไม่ตาม redirect (307 ไม่ถูกตามไป /chat/login)", () => {
  const hits = seen;
  expect(hits.length).toBeGreaterThan(0);
  for (const h of hits) {
    expect(h.path).toBe("/chat/home");
    expect(h.cookie).toBe("__Host-eh_sid=smoke-expired-cookie-fake-not-a-session");
  }
});
