/** #link-daily-check (issue #273): ทุกเส้นทางที่โค้ดสร้างต้องมีหน้าจริง (เคส /chat/out) + ตัวตรวจรายวัน */
import { describe, expect, it } from "vitest";
import { hasPage, hrefsIn, isRed, issueBody, pagesToCheck, pathsIn, PUBLIC_PAGES, routeOf, SAMPLE, SWITCHED_OFF, syncIssue } from "../scripts/link-check-lib.mjs";

const pages = Object.keys(import.meta.glob(["../src/app/**/page.tsx", "../src/app/**/route.ts"], { query: "?url", import: "default", eager: false }));
const routes = pages.map(routeOf);
const statics = Object.keys(import.meta.glob("../public/*", { query: "?url", import: "default", eager: false })).map((p) => p.replace("../public", ""));
const src = import.meta.glob(["../src/**/*.{ts,tsx}", "!../src/**/*.gen.ts", "!../src/**/*.d.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** ไม่ใช่หน้าของเรา (เหตุผลต้องชัด) */
const OTHER: [RegExp, RegExp, string][] = [
  [/^\/(issues|sessions)([/?]|$)/, /src\/server\//, "API ของ GitHub / Cloudflare Realtime"],
  [/^\/_shell\//, /src\/server\//, "ทางล็อกอินร่วมระหว่าง shell กับแชท (Worker ตอบเอง ไม่ใช่หน้า)"],
  [/^\/watch$/, /ClipCard\.tsx$/, "เส้นทางของ youtube.com (เทียบ ไม่ใช่ลิงก์)"],
  [/^\/help\/calls\//, /ai\/call-help\.ts$/, "หน้าช่วยเหลือของ shell app.aaiixz.com"],
  [/^\/__share\//, /./, "ชื่อช่องแคชของไฟล์ที่แชร์เข้าแอป"],
  [/^\/still\//, /services\/stickers\.ts$/, "ส่วนของที่อยู่ไฟล์สติกเกอร์"],
  [/^\/(c|dm|support)\/$/, /lib\/app-mode\.ts$/, "คำนำหน้าสำหรับเทียบ"],
];
const missing = (files: Record<string, string>) =>
  Object.entries(files).flatMap(([f, s]) => pathsIn(s).filter((p) => !hasPage(p, routes, statics) && !OTHER.some(([re, file]) => re.test(p) && file.test(f))).map((p) => `${p} ← ${f.replace("../", "")}`));

describe("ลิงก์ที่โค้ดสร้างมีหน้าจริง", () => {
  it("อ่านโค้ดได้จริง", () => {
    expect(Object.keys(src).length).toBeGreaterThan(200);
    expect(routes).toContain("/c/[room]");
    const all = new Set(Object.values(src).flatMap(pathsIn));
    for (const p of ["/home", "/friends/add?do=scan", "/u/*?from=", "/manifest.webmanifest"]) expect([...all], p).toContain(p);
  });
  it("ไม่มีเส้นทางที่ไม่มีหน้า", () => expect(missing(src)).toEqual([]));
  it("จับเคส /chat/out ได้ทุกแบบที่เคยเขียน", () => {
    for (const s of ["<a href={`/chat/out?url=${encodeURIComponent(p)}`}>", "<Link href={`/out?url=${x}`}>", 'router.push("/out")', 'withBase("/out")', "const to = '/chat/out'", "`/out/${id}`"]) expect(missing({ "../src/x.tsx": s }), s).toHaveLength(1);
    for (const s of ['<Link href="/home">', "`/c/${encodeURIComponent(a ? `x${b}` : c)}?at=${n}`", "// '/chat/out' เลิกใช้", "/* `/out` */", "`/share${q.size ? `?${q}` : ''}`", 'fetch("/chat/api/me")']) expect(missing({ "../src/x.tsx": s }), s).toEqual([]);
  });
});

describe("ตัวตรวจรายวัน", () => {
  it("รายการหน้ามาจากโค้ด · หน้าใหม่ที่มีตัวแปรต้องใส่ค่าสมมติ · ค่าที่ตั้งไว้ยังมีหน้าจริง", () => {
    const list = pagesToCheck(pages);
    expect(list).toHaveLength(pages.length - Object.keys(SWITCHED_OFF).length);
    expect(list).toEqual(expect.arrayContaining(["/", "/home", "/c/link-check", "/settings/profile"]));
    for (const r of [...Object.keys(SWITCHED_OFF), ...Object.keys(SAMPLE), ...PUBLIC_PAGES]) expect(routes, r).toContain(r);
    expect(() => pagesToCheck(["src/app/new-thing/[id]/page.tsx"])).toThrow(/new-thing/);
  });
  it("href: เฉพาะเว็บเรา · ไม่เปิด API · ตัด #", () => {
    const h = "https://arena.aaiixz.com";
    expect(hrefsIn('<a href="/chat/help#a"><a href="/chat/api/auth/google/start"><a href="https://x.com/"><link href="/chat/icons/a.png?v=1&amp;b=2"><a href="mailto:a@b.c">', `${h}/chat/login`, [h])).toEqual([`${h}/chat/help`, `${h}/chat/icons/a.png?v=1&b=2`]);
  });
  it("404/5xx/ต่อไม่ได้ = แดง · 200/307/401/403/429 = ไม่แดง", () => {
    expect([0, 404, 410, 500, 503].every(isRed)).toBe(true);
    expect([200, 204, 307, 401, 403, 429].some(isRed)).toBe(false);
  });
  it("issue เดียว: เปิด → อัปเดต → ปิดเอง · ไม่แตะ issue ของคนอื่น", async () => {
    type I = { number: number; title: string; body?: string; state: string };
    const db: I[] = [{ number: 1, title: "เรื่องอื่น", state: "open" }];
    const calls: string[] = [];
    const gh = async (path: string, method = "GET", b?: unknown) => {
      calls.push(`${method} ${path.split("?")[0]}`);
      if (method === "GET") return db.filter((i) => i.state === "open");
      if (path.endsWith("/comments")) return {};
      if (method === "POST") return db.push({ number: 2, state: "open", ...(b as { title: string }) });
      return Object.assign(db.find((i) => path.endsWith(`/${i.number}`))!, b);
    };
    const red = [{ url: "https://a/chat/out", status: 404, from: "x" }];
    expect(await syncIssue(gh, "o/r", [], "t")).toBe("none");
    expect(await syncIssue(gh, "o/r", red, "t")).toBe("opened");
    expect(await syncIssue(gh, "o/r", [...red, ...red], "t")).toBe("updated");
    expect(db[1].body).toContain("2 ลิงก์");
    expect(await syncIssue(gh, "o/r", [], "t")).toBe("closed");
    expect(db).toHaveLength(2);
    expect(db[0].state).toBe("open");
    expect(calls.filter((c) => c.includes("/1"))).toEqual([]);
    expect(issueBody(red, "t")).toContain("| `https://a/chat/out` | 404 |");
  });
});
