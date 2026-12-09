/** #esport-legalpack: docs/legal-review-pack.md ต้องตรงกับข้อความในโค้ด (ถ้าแก้โค้ดแล้วลืมรัน node scripts/legal-pack.mjs → test แดง) */
import { describe, expect, it } from "vitest";
import pack from "../docs/legal-review-pack.md?raw";
import { consentConfirmedEmail, parentRequestEmail } from "../src/consent/emails";
import { CONSENT_TEXTS, CURRENT_CONSENT_VERSION } from "../src/consent/texts";
import * as EN from "../src/i18n/locales/en";
import * as TH from "../src/i18n/locales/th";
import { LEGAL, LEGAL_VERSION } from "../src/legal/docs";

describe("ชุดเอกสารส่งทนาย", () => {
  it("หัวไฟล์ = ร่าง ไม่ใช่ฉบับจริง + เวอร์ชันปัจจุบัน", () => {
    expect(pack).toContain("**ร่าง ไม่ใช่ฉบับจริง**");
    expect(pack).toContain(`เวอร์ชันกฎหมาย \`${LEGAL_VERSION}\``);
    expect(pack).toContain(`ยินยอมผู้ปกครอง \`${CURRENT_CONSENT_VERSION}\``);
  });

  it("มีข้อความร่างทุกฉบับคำต่อคำ", () => {
    const want: string[] = [];
    for (const doc of Object.values(LEGAL)) for (const d of [doc.th, doc.en]) for (const s of d.sections) want.push(d.title, s.h, ...s.p);
    const c = CONSENT_TEXTS[CURRENT_CONSENT_VERSION];
    for (const t of [c.th, c.en]) want.push(t.title, ...t.body, t.agree, t.decline);
    for (const u of [TH.u, EN.u]) want.push(u.acceptLegal, u.loginAgeLine, u.waitlistConsent, u.deleteWarn);
    want.push(parentRequestEmail({ who: "W", version: "V", link: "L", deadline: "D" }).subject, consentConfirmedEmail({ version: "V", at: "A", link: "L" }).subject);
    for (const w of want) expect(pack, w).toContain(w);
  });

  it("ไม่มี secret/token", () => {
    expect(pack).not.toMatch(/(re_[A-Za-z0-9]{16,}|sk_(live|test)_|-----BEGIN|api[_-]?key\s*[:=])/i);
  });
});
