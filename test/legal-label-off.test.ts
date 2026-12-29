/** #legal-label-off (issue #229): หน้านโยบาย/ข้อกำหนด/แนวปฏิบัติไม่มีป้ายร่าง · สาระตรงกับ r7 ทุกตัวอักษร · ห้ามอ้างว่าทนายตรวจแล้ว */
import { describe, expect, it } from "vitest";
import { CONSENT_TEXTS, CURRENT_CONSENT_VERSION } from "../src/consent/texts";
import { locales } from "../src/i18n/dict";
import { loadLocale } from "../src/i18n/load";
import { LEGAL, LEGAL_VERSION } from "../src/legal/docs";
import page from "../src/components/LegalPage.tsx?raw";

const LABEL = /ร่าง|ฉบับจริง|\bdraft\b|pending legal review|not final|草稿|草案|审核|초안|검토|ຮ່າງ|ລໍຖ້າ|bản nháp|luật sư/i;
const CLAIM = /ทนาย|lawyer|attorney|legally reviewed|reviewed by|律师|변호사|ທະນາຍ/i;

describe("#legal-label-off", () => {
  it("ข้อความ 3 หน้า + เวอร์ชัน ไม่มีป้ายร่าง และไม่อ้างว่าทนายตรวจ", () => {
    const all = JSON.stringify(LEGAL);
    expect(all).not.toMatch(LABEL);
    expect(all).not.toMatch(CLAIM);
    expect(LEGAL_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}-r8$/);
  });

  it("ข้อความ UI ที่หน้ากฎหมายใช้ ครบ 6 ภาษา ไม่มีป้ายร่าง · คีย์ draftLegal ถูกลบ", async () => {
    const keys = [...page.matchAll(/\{u\.(\w+)\}/g)].map((m) => m[1]);
    expect(keys).toContain("legalUpdated");
    for (const l of locales) {
      const d = await loadLocale(l);
      const u = d.u as unknown as Record<string, string>;
      expect("draftLegal" in u, l).toBe(false);
      for (const s of [...keys.map((k) => u[k]), d.t.legalFallbackNote]) {
        expect(typeof s, l).toBe("string");
        expect(s, l).not.toMatch(LABEL);
        expect(s, l).not.toMatch(CLAIM);
      }
    }
  });

  it("ใส่ป้ายกลับ = r7 เดิมทุกตัวอักษร (ไม่มีสาระอื่นเปลี่ยน)", async () => {
    const x = structuredClone(LEGAL);
    for (const d of Object.values(x)) {
      d.th.title += " (ร่าง)";
      d.en.title += " (draft)";
    }
    const add = (p: string[], start: string, tail: string) => {
      const i = p.findIndex((s) => s.includes(start));
      expect(i).toBeGreaterThanOrEqual(0);
      p[i] += tail;
    };
    for (const s of x.terms.th.sections) if (s.p.some((t) => t.includes("(as is)"))) add(s.p, "(as is)", " — ร่าง รอทนายกำหนดถ้อยคำ");
    for (const s of x.terms.en.sections) if (s.p.some((t) => t.includes("Provided as is"))) add(s.p, "Provided as is", " — draft, wording pending legal review");
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(x))))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(h).toBe("cd12edb08b4a5a5ae70c462f0f47548e2bd2c77a05c47fa1764792df0f91c8aa"); // sha256 ของ LEGAL r7 บน main a0cb631
  });

  it("ข้อความยินยอมผู้ปกครองยังเป็นร่างตามเดิม", () => {
    expect(CURRENT_CONSENT_VERSION).toBe("draft-2026-12-27-aaiixz-chat");
    expect(CONSENT_TEXTS[CURRENT_CONSENT_VERSION].draft).toBe(true);
  });
});
