/**
 * #chat-domain (issue 283): ก่อน deploy production ทุกครั้ง — chat.aaiixz.com มี DNS ที่ไม่ใช่ของ Worker นี้ = แดงและหยุด
 * ครั้งแรก (โดเมนยังไม่ใช่ของเรา) ตรวจเพิ่มว่า shell 1ก ขึ้นแล้ว ไม่งั้นล็อกอินที่ chat ได้ 400
 * อ่านอย่างเดียว: ไม่สร้าง/แก้/ลบโดเมนหรือ DNS (changeset = แผนล่วงหน้าที่ wrangler ใช้ถาม ไม่ลงมือ) · ไม่พิมพ์ token
 * ใช้ใน GitHub Actions: CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
 */
import { appendFileSync } from "node:fs";
import { CALLBACK, domainVerdict, HOST, shellReady, WORKER } from "./chat-domain-lib.mjs";

const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, GITHUB_STEP_SUMMARY } = process.env;
const say = (s) => (console.log(s), GITHUB_STEP_SUMMARY && appendFileSync(GITHUB_STEP_SUMMARY, `${s}\n`));
/** ลอง 3 ครั้ง · ยังไม่ได้ = null */
async function tries(what, f) {
  for (let i = 1; i <= 3; i++) {
    try {
      return await f();
    } catch (e) {
      console.log(`- ${what}: ครั้งที่ ${i} ไม่ได้ (${e instanceof Error ? e.message : "?"})`);
      if (i < 3) await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  return null;
}
async function cf(path, init = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) throw new Error(`http ${r.status} code ${j?.errors?.[0]?.code ?? "-"}`);
  return j.result;
}
async function dnsOf(host) {
  const out = [];
  for (const type of ["A", "AAAA", "CNAME", "NS"]) {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(10_000) });
    const j = await r.json();
    if (!r.ok || (j.Status !== 0 && j.Status !== 3)) throw new Error(`dns ${type} ${r.status}/${j.Status}`);
    for (const a of j.Answer ?? []) out.push(`${type} ${a.data}`);
  }
  return [...new Set(out)];
}

say(`### ตรวจโดเมนใหม่ก่อน deploy (#chat-domain)`);
if (!token || !account) {
  say("- ❌ ไม่มี CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID → หยุด");
  process.exit(1);
}
const domains = await tries("รายการโดเมน", () => cf(`/domains?hostname=${HOST}`));
let changeset = null;
let dns = null;
if (domains && !domains.some((d) => d.hostname === HOST)) {
  const plan = ["arena.aaiixz.com", HOST].map((hostname) => ({ hostname }));
  changeset = await tries("แผนโดเมน", () => cf(`/scripts/${WORKER}/domains/changeset?replace_state=true`, { method: "POST", body: JSON.stringify(plan) }));
  dns = await tries("DNS", () => dnsOf(HOST));
}
const v = domainVerdict({ domains, changeset, dns });
say(`- ${v.ok ? "✅" : "❌"} ${v.why}`);
if (!v.ok) {
  say(`- หยุดก่อน deploy · ยังไม่ได้เปลี่ยนอะไร · ดู Cloudflare › aaiixz.com › DNS ค้นคำว่า chat`);
  process.exit(1);
}
if (!v.ours) {
  const state = "chat-domain-precheck-0000";
  const r = await tries("shell", async () => {
    const x = await fetch(`https://app.aaiixz.com/_shell/sso?state=${state}&return_to=${encodeURIComponent(CALLBACK)}`, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (x.status >= 500) throw new Error(`http ${x.status}`);
    return { status: x.status, location: x.headers.get("location") };
  });
  const ok = !!r && shellReady(r.status, r.location);
  say(ok ? "- ✅ app.aaiixz.com รับทางกลับของ chat แล้ว (1ก ขึ้นแล้ว)" : `- ❌ app.aaiixz.com ยังไม่รับทางกลับของ chat (ตอบ ${r?.status ?? "ไม่ได้"}) → 1ก ต้องขึ้นก่อน · หยุดก่อน deploy`);
  if (!ok) process.exit(1);
}
