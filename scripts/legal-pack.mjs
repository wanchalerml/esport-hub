// สร้างส่วน "ข้อความร่างฉบับเต็ม" ใน docs/legal-review-pack.md จากโค้ดจริงคำต่อคำ (#esport-legalpack)
// ใช้: node scripts/legal-pack.mjs  (แก้เฉพาะช่วงระหว่าง GENERATED:START/END + บรรทัดหัวไฟล์ commit/วันที่)
// ห้ามแก้ถ้อยคำในไฟล์ .md ด้วยมือ — แก้ที่โค้ด (เพิ่มเวอร์ชันใหม่) แล้วรันสคริปต์นี้
import { build } from "esbuild";
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "legal-"));
const out = join(dir, "l.mjs");
await build({
  stdin: {
    contents: `export * from "./src/legal/docs.ts"; export * from "./src/consent/texts.ts"; export * from "./src/consent/emails.ts";
      export * as TH from "./src/i18n/locales/th.ts"; export * as EN from "./src/i18n/locales/en.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  alias: { "@": resolve("src") },
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: out,
  logLevel: "silent",
});
const m = await import(pathToFileURL(out).href);

const L = [];
const q = (s) => s.split("\n").map((x) => `> ${x}`).join("\n");
const ui = { th: m.TH.u, en: m.EN.u };
const dict = { th: m.TH.t, en: m.EN.t };

L.push(`### 3.1 ข้อความยินยอมผู้ปกครอง (หน้า /consent/parent) — เวอร์ชัน \`${m.CURRENT_CONSENT_VERSION}\` (ใช้อยู่)`);
L.push(`แถบบนหน้า: TH “${dict.th.draftBanner}” · EN “${dict.en.draftBanner}”`);
const c = m.CONSENT_TEXTS[m.CURRENT_CONSENT_VERSION];
for (const lang of ["th", "en"]) {
  const t = c[lang];
  L.push(`\n**${lang.toUpperCase()} — ${t.title}**\n`);
  t.body.forEach((p, i) => L.push(`${i + 1}. ${p}`));
  L.push(`\nปุ่ม: [${t.agree}] · [${t.decline}]`);
}
const old = Object.keys(m.CONSENT_TEXTS).filter((v) => v !== m.CURRENT_CONSENT_VERSION);
if (old.length) L.push(`\nเวอร์ชันเก่าที่เก็บไว้เป็นหลักฐาน (ไม่ได้ใช้แล้ว): ${old.map((v) => `\`${v}\``).join(", ")}`);

L.push(`\n### 3.2 อีเมลถึงผู้ปกครอง (ส่งผ่าน Resend · ข้อความในวงเล็บ <> = ค่าที่ระบบเติม)`);
const r = m.parentRequestEmail({ who: "<ชื่อที่แสดงของผู้เยาว์>", version: m.CURRENT_CONSENT_VERSION, link: "<ลิงก์ยินยอม ใช้ครั้งเดียว>", deadline: "<วันครบ 14 วัน YYYY-MM-DD>" });
L.push(`\n**ก. ขอความยินยอม** — หัวเรื่อง: ${r.subject}\n`, q(r.text));
const k = m.consentConfirmedEmail({ version: m.CURRENT_CONSENT_VERSION, at: "<เวลา ISO 8601 UTC>", link: "<ลิงก์ถอนความยินยอม>" });
L.push(`\n**ข. ยืนยันหลังกดยินยอม** — หัวเรื่อง: ${k.subject}\n`, q(k.text));

const names = { privacy: "/privacy", terms: "/terms", guidelines: "/guidelines" };
let n = 3;
for (const doc of ["privacy", "terms", "guidelines"]) {
  L.push(`\n### 3.${n++} ${names[doc]} — เวอร์ชัน \`${m.LEGAL_VERSION}\``);
  L.push(`แถบบนหน้า: เวอร์ชัน + วันที่ปรับปรุง (เอาป้ายร่างออก 29 ธ.ค. 2569 · ทนายยังไม่ตรวจ)`);
  for (const lang of ["th", "en"]) {
    const d = m.LEGAL[doc][lang];
    L.push(`\n**${lang.toUpperCase()} — ${d.title}**`);
    for (const s of d.sections) {
      L.push(`\n*${s.h}*`);
      for (const p of s.p) L.push(`- ${p}`);
    }
  }
}

L.push(`\n### 3.${n++} บรรทัดยืนยันอายุใต้ปุ่มเข้าสู่ระบบ (หน้า /login · /onboarding · ลิงก์เชิญ) — ไม่มีช่องติ๊ก ไม่ถามวันเกิด (#arena-no-age-step-ก) · บันทึกเวอร์ชัน \`${m.LEGAL_VERSION}\` ต่อเอกสาร 3 ฉบับเมื่อสมัครเสร็จ`);
L.push(`- TH: ${ui.th.loginAgeLine}`, `- EN: ${ui.en.loginAgeLine}`, "- ({terms} / {privacy} = ลิงก์ไปหน้าข้อกำหนด / นโยบายความเป็นส่วนตัว · zh-Hans/ko/lo/vi = แปลโดยเครื่อง รอตรวจ)");
L.push(`- แผ่นถามวันเกิดตอนจะใช้ (#arena-age-jit-ก) TH: ${ui.th.ageAskTitle} — ${ui.th.ageAskBody}`, `- EN: ${ui.en.ageAskTitle} — ${ui.en.ageAskBody}`);
L.push(`- (เดิม ช่องติ๊ก — เลิกใช้) TH: ☐ ${ui.th.acceptLegal}`, `- EN: ☐ ${ui.en.acceptLegal}`);
L.push(`- ช่วงเบต้า TH: “${ui.th.betaNote}” · EN: “${ui.en.betaNote}”`);
L.push(`\n### 3.${n++} ข้อความยินยอม waitlist (หน้า /waitlist) — บันทึกเวอร์ชัน \`${m.LEGAL_VERSION}\` + เวลา`);
L.push(`- หัวข้อ TH: ${ui.th.waitlistTitle} · EN: ${ui.en.waitlistTitle}`);
L.push(`- TH: ☐ ${ui.th.waitlistConsent}`, `- EN: ☐ ${ui.en.waitlistConsent}`);
L.push(`- หลังส่ง TH: “${ui.th.waitlistDone}” · EN: “${ui.en.waitlistDone}”`);
L.push(`\n### 3.${n++} ข้อความลบบัญชี (หน้า /settings)`);
L.push(`- TH: “${ui.th.deleteWarn}”`, `- EN: “${ui.en.deleteWarn}”`);

const file = "docs/legal-review-pack.md";
const md = readFileSync(file, "utf8");
const a = md.indexOf("<!-- GENERATED:START -->");
const b = md.indexOf("<!-- GENERATED:END -->");
if (a < 0 || b < 0) throw new Error("ไม่พบ GENERATED markers");
const commit = execSync("git rev-parse --short HEAD").toString().trim();
const today = new Date().toISOString().slice(0, 10);
const next = (md.slice(0, a) + "<!-- GENERATED:START -->\n" + L.join("\n") + "\n" + md.slice(b))
  .replace(/^(> สร้างจากโค้ด: ).*$/m, `$1commit \`${commit}\` · ${today} · เวอร์ชันกฎหมาย \`${m.LEGAL_VERSION}\` · ยินยอมผู้ปกครอง \`${m.CURRENT_CONSENT_VERSION}\``);
writeFileSync(file, next);
console.log(`legal pack: ${L.length} บรรทัด · commit ${commit}`);
