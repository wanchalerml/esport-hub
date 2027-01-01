/**
 * #link-daily-check (issue #273): ส่วนคำนวณล้วน (ไม่แตะเครือข่าย/ไฟล์) — ใช้ทั้ง scripts/link-check.mjs (รายวัน) และ test/links-exist.test.ts (ทุก PR)
 */

/** src/app/…/page.tsx|route.ts → "/c/[room]" */
export const routeOf = (file) => "/" + file.replace(/^.*src\/app\//, "").replace(/\/?(page\.tsx|route\.ts)$/, "");

/** ปิดด้วยสวิตช์ = 404 ตามปกติ (หน้ามีจริงในโค้ด) → ไม่ตรวจบนเว็บจริง */
export const SWITCHED_OFF = {
  "/preview-login": "เฉพาะ preview · production = 404 เสมอ",
  "/login/review": "สวิตช์ผู้ตรวจ Google Play",
  "/waitlist": "ใช้ตอน BETA_MODE=1",
};
/** ตัวแปรในเส้นทาง → ค่าสมมติ (ไม่ใช่ของจริง) · หน้าที่ต้องล็อกอินเด้งไปล็อกอิน = มีหน้า */
export const SAMPLE = {
  "/c/[room]": "/c/link-check",
  "/dm/[user]": "/dm/link-check",
  "/f/[token]": "/f/link-check",
  "/invite/[code]": "/invite/link-check",
  "/s/[id]": "/s/link-check",
  "/settings/[section]": "/settings/profile",
  "/u/[id]": "/u/link-check",
  "/voice-lab/[token]": "/voice-lab/link-check",
};
/** หน้าที่เปิดได้โดยไม่ล็อกอิน → อ่าน href ทุกตัวในหน้า */
export const PUBLIC_PAGES = ["/", "/login", "/terms", "/privacy", "/guidelines", "/help", "/account/delete"];

/** รายการหน้าที่ต้องเปิดจากไฟล์จริง · หน้าใหม่ที่มีตัวแปรแต่ไม่มีค่าสมมติ = โยน error (กันลืม) */
export function pagesToCheck(files) {
  return files.map(routeOf).sort().filter((r) => !(r in SWITCHED_OFF)).map((r) => {
    if (!r.includes("[")) return r;
    if (!SAMPLE[r]) throw new Error(`link-check: เพิ่มค่าสมมติของ ${r} ใน SAMPLE`);
    return SAMPLE[r];
  });
}

/** มีหน้า/ไฟล์ที่รับเส้นทางนี้ไหม (ส่วนที่มาจากตัวแปรในโค้ดเขียนเป็น "*") */
export function hasPage(path, routes, statics) {
  const clean = path.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  if (statics.includes(clean)) return true;
  const segs = clean.split("/");
  return routes.some((r) => {
    const rs = (r === "/" ? "" : r.replace(/\/$/, "")).split("/");
    const cs = clean === "/" ? [""] : segs;
    return rs.length === cs.length && rs.every((x, i) => (x.startsWith("[") ? cs[i] !== "" : x === cs[i]));
  });
}

/** template literal → ตัด ${…} (ซ้อนวงเล็บได้) เป็น "*" */
function literal(src, at) {
  const q = src[at];
  let out = "";
  for (let i = at + 1; i < src.length; i++) {
    const c = src[i];
    if (c === q) return out;
    if (c === "\n" && q !== "`") return null;
    if (c === "\\") i++;
    else if (q === "`" && c === "$" && src[i + 1] === "{") {
      let d = 1;
      for (i += 2; i < src.length && d; i++) d += src[i] === "{" ? 1 : src[i] === "}" ? -1 : 0;
      i--;
      out += "*";
    } else out += c;
  }
  return null;
}

/** ไม่ใช่หน้าเว็บ: API/สื่อ/ไฟล์ใน public ที่ชื่อมาจากตัวแปร */
const NOT_PAGE = /^\/(api|m|ai|icons|stickers|ui-3d|guide|games)(\/|$)/;
/**
 * ทุกข้อความในโค้ดที่เป็นเส้นทางของแอป ("/x…" หรือ "/chat/x…") — ครอบ href= · router.push/replace · redirect · withBase · ตัวแปรที่ส่งต่อ
 * (เคส /chat/out: หน้าถูกลบแต่โค้ดยังสร้างลิงก์)
 */
export function pathsIn(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
  const out = new Set();
  for (const m of code.matchAll(/(["'`])\/(?=[A-Za-z_"'`?#])/g)) {
    let p = literal(code, m.index);
    if (!p || /[\s<>|()^\\]/.test(p)) continue;
    if (p.startsWith("/chat*")) continue; // withBase เขียนเอง
    p = p.replace(/^\/chat(?=\/|$|\?|#)/, "") || "/";
    if (p.startsWith("*")) continue;
    // ตัวแปรต่อท้ายชื่อหน้า ("/share*" = `/share${q ? "?…" : ""}`) = ส่วน query
    p = p.replace(/([^/])\*+$/, "$1");
    if (!p.startsWith("/") || NOT_PAGE.test(p)) continue;
    out.add(p);
  }
  return [...out];
}

/** href ในหน้า HTML ที่ชี้เว็บเราเอง (ไม่เปิด API · ไม่ไปเว็บอื่น) */
export function hrefsIn(html, page, hosts) {
  const out = new Set();
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    let u;
    try {
      u = new URL(m[1].replaceAll("&amp;", "&"), page);
    } catch {
      continue;
    }
    if (!hosts.includes(u.origin) || /^\/chat\/api\//.test(u.pathname) || u.pathname.startsWith("/chat/_next/")) continue;
    u.hash = "";
    out.add(u.href);
  }
  return [...out];
}

/** 404/410/5xx/ต่อไม่ได้ (0) = แดง */
export const isRed = (status) => status === 0 || status === 404 || status === 410 || status >= 500;

export const TITLE = "[link-check] ลิงก์เสียในเว็บจริง";
const esc = (s) => String(s).replace(/[`|\n\r]/g, " ");
export function issueBody(red, at) {
  return [`ตรวจเมื่อ ${at} (เวลาไทย) · ลองซ้ำ 2 ครั้งห่าง 30 วิ แล้วยังเสีย ${red.length} ลิงก์`, "", "| URL | รหัส | เจอจาก |", "| --- | --- | --- |", ...red.slice(0, 100).map((r) => `| \`${esc(r.url)}\` | ${r.status || "ต่อไม่ได้"} | ${esc(r.from)} |`), "", "กลับมาเขียวแล้ว issue นี้ปิดเอง · รายการมาจาก `scripts/link-check.mjs`"].join("\n");
}

/** เปิด/อัปเดต/ปิด issue เดียว · gh(path, method, body) → JSON */
export async function syncIssue(gh, repo, red, at) {
  const list = await gh(`/repos/${repo}/issues?state=open&creator=${encodeURIComponent("github-actions[bot]")}&per_page=100`);
  const cur = list.find((i) => i.title.startsWith("[link-check]") && !i.pull_request);
  if (red.length) {
    const body = issueBody(red, at);
    if (!cur) return void (await gh(`/repos/${repo}/issues`, "POST", { title: TITLE, body })), "opened";
    await gh(`/repos/${repo}/issues/${cur.number}`, "PATCH", { body });
    return "updated";
  }
  if (!cur) return "none";
  await gh(`/repos/${repo}/issues/${cur.number}/comments`, "POST", { body: `เขียวแล้ว ${at} (เวลาไทย) · ปิดเอง` });
  await gh(`/repos/${repo}/issues/${cur.number}`, "PATCH", { state: "closed" });
  return "closed";
}
