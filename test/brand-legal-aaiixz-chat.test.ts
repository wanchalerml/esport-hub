// #brand-aaiixz-chat PR B: ข้อความกฎหมายเปลี่ยนแค่ชื่อแอป = เวอร์ชันใหม่ · เวอร์ชันเดิมต้องอยู่ครบคำต่อคำ (หลักฐาน)
import { describe, expect, it } from "vitest";
import { CONSENT_TEXTS, CURRENT_CONSENT_VERSION } from "../src/consent/texts";
import { STT_PAIR_CONSENT_TEXTS, STT_PAIR_CONSENT_VERSION } from "../src/consent/stt-pairs";
import { consentConfirmedEmail, parentRequestEmail } from "../src/consent/emails";
import { LEGAL, LEGAL_VERSION } from "../src/legal/docs";

const swap = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll("AaiixZ Arena", "AaiixZ Chat"));
const noVersion = <T extends { version: string }>(v: T) => ({ ...v, version: "" });

describe("ข้อความกฎหมาย AaiixZ Chat (เวอร์ชันใหม่ · ของเดิมเก็บไว้)", () => {
  it("ยินยอมผู้ปกครอง: ชี้เวอร์ชันใหม่ · ต่างจากเดิมแค่ชื่อแอป · ของเดิมยังอยู่", () => {
    expect(CURRENT_CONSENT_VERSION).toBe("draft-2026-12-27-aaiixz-chat");
    const old = CONSENT_TEXTS["draft-2026-12-01-arena"];
    const cur = CONSENT_TEXTS[CURRENT_CONSENT_VERSION];
    expect(old.th.title).toContain("AaiixZ Arena");
    expect(cur.draft).toBe(true);
    expect(noVersion(cur)).toEqual(noVersion(swap(old)));
    expect(JSON.stringify(cur)).not.toMatch(/Arena/);
    expect(Object.keys(CONSENT_TEXTS)).toEqual(["draft-2026-12-01", "draft-2026-12-01-arena", "draft-2026-12-27-aaiixz-chat"]);
  });

  it("ยินยอมเก็บคู่เสียง: เวอร์ชันใหม่ ต่างแค่ชื่อแอป · ของเดิมยังอยู่", () => {
    expect(STT_PAIR_CONSENT_VERSION).toBe("draft-2026-12-27-stt-aaiixz-chat");
    const old = STT_PAIR_CONSENT_TEXTS["draft-2026-12-12-stt"];
    const cur = STT_PAIR_CONSENT_TEXTS[STT_PAIR_CONSENT_VERSION];
    expect(old.en.body.join(" ")).toContain("AaiixZ Arena");
    expect(noVersion(cur)).toEqual(noVersion(swap(old)));
    expect(JSON.stringify(cur)).not.toMatch(/Arena/);
  });

  it("หน้ากฎหมาย r7 + อีเมลผู้ปกครอง: ไม่มี Arena (โดเมน arena.aaiixz.com คงเดิม)", () => {
    expect(LEGAL_VERSION).toBe("draft-2026-12-28-r7");
    const legal = JSON.stringify(LEGAL);
    expect(legal).toContain("AaiixZ Chat (arena.aaiixz.com)");
    expect(legal).toContain("ประวัติการโทร"); // เนื้อหา r6 ของ main (#call-history-legal-ก) ต้องอยู่ครบ
    expect(legal.replaceAll("arena.aaiixz.com", "")).not.toMatch(/Arena/);
    const mails = JSON.stringify([
      parentRequestEmail({ who: "x", version: CURRENT_CONSENT_VERSION, link: "L", deadline: "D" }),
      consentConfirmedEmail({ version: CURRENT_CONSENT_VERSION, at: "T", link: "L" }),
    ]);
    expect(mails).toContain("AaiixZ Chat");
    expect(mails).not.toMatch(/Arena/);
  });
});
