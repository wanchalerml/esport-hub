/**
 * #stt-correct (superapp-94): ยินยอมเก็บ "คู่" เสียง + คำถอดเดิม + คำที่แก้ เพื่อวัด/ปรับการถอดเสียง
 * **ร่าง (DRAFT) ยังไม่ใช่ฉบับจริง** — ทนายตรวจพร้อม legal-review-pack · กฎหมายลาว/ส่งข้อมูลนอกประเทศ = Kelvin ตัดสิน
 * มีแค่ th/en (ห้ามแปลเอง) · ภาษาอื่นแสดง en · สวิตช์ STT_PAIRS_ENABLED ต้องปิดบน prod จนกว่า Kelvin อนุมัติข้อความ
 * เปลี่ยนข้อความ = เพิ่มเวอร์ชันใหม่ แล้วชี้ STT_PAIR_CONSENT_VERSION ไปที่เวอร์ชันนั้น (ผู้ที่ยินยอมฉบับเก่าต้องยินยอมใหม่ก่อนเก็บคู่ใหม่)
 */
export interface SttPairConsentText {
  version: string;
  draft: boolean;
  th: { title: string; body: string[]; agree: string };
  en: { title: string; body: string[]; agree: string };
}

/** ระยะเก็บสูงสุด (เสนอ · ปรับได้ตามที่ทนาย/Kelvin กำหนด) */
export const STT_PAIR_RETENTION_DAYS = 365;

export const STT_PAIR_CONSENT_TEXTS: Record<string, SttPairConsentText> = {
  "draft-2026-12-12-stt": {
    version: "draft-2026-12-12-stt",
    draft: true,
    th: {
      title: "ช่วยให้ถอดเสียงแม่นขึ้น (ไม่บังคับ)",
      body: [
        "เมื่อคุณแก้คำถอดเสียงของข้อความเสียงของคุณเอง เราจะเก็บไฟล์เสียงนั้น คำที่ระบบถอดได้ และคำที่คุณแก้ ไว้ด้วยกัน",
        "ใช้เพื่อวัดความแม่นยำและปรับปรุงการถอดเสียงของ AaiixZ Arena เท่านั้น (เช่น ชุดทดสอบ และคำศัพท์ช่วยถอดเสียงของแต่ละภาษา) ไม่ใช้โฆษณา ไม่ขาย และไม่เปิดให้ผู้ใช้อื่นเห็น",
        "เก็บในพื้นที่ส่วนตัวที่เข้าถึงได้เฉพาะผู้ดูแลระบบที่ตรวจคู่คำ ไม่เกิน 1 ปี",
        "คุณถอนความยินยอมได้ทุกเมื่อในหน้าตั้งค่า เมื่อถอน เราจะลบคู่ที่เก็บไว้ทั้งหมดของคุณทันที ไม่ยินยอมก็ยังแก้คำถอดเสียงได้ตามปกติ",
        "ผู้ใช้อายุต่ำกว่า 18 ปี หรือที่ยังไม่ได้ระบุอายุ ระบบจะไม่เก็บ",
      ],
      agree: "ยินยอมให้เก็บ",
    },
    en: {
      title: "Help improve transcription (optional)",
      body: [
        "When you correct the transcript of your own voice message, we keep that audio file, the original transcript and your correction together.",
        "They are used only to measure and improve AaiixZ Arena transcription (for example test sets and per-language vocabulary hints). Not used for ads, not sold and never shown to other users.",
        "Stored in private storage that only the administrators who review corrections can access, for up to 1 year.",
        "You can withdraw at any time in Settings; we then delete all of your stored pairs immediately. You can still correct transcripts without agreeing.",
        "Nothing is stored for users under 18 or users whose age is unknown.",
      ],
      agree: "I agree",
    },
  },
  // #brand-aaiixz-chat: เปลี่ยนแค่ชื่อแอป · ฉบับเดิมเก็บไว้เป็นหลักฐาน
  "draft-2026-12-27-stt-aaiixz-chat": {
    version: "draft-2026-12-27-stt-aaiixz-chat",
    draft: true,
    th: {
      title: "ช่วยให้ถอดเสียงแม่นขึ้น (ไม่บังคับ)",
      body: [
        "เมื่อคุณแก้คำถอดเสียงของข้อความเสียงของคุณเอง เราจะเก็บไฟล์เสียงนั้น คำที่ระบบถอดได้ และคำที่คุณแก้ ไว้ด้วยกัน",
        "ใช้เพื่อวัดความแม่นยำและปรับปรุงการถอดเสียงของ AaiixZ Chat เท่านั้น (เช่น ชุดทดสอบ และคำศัพท์ช่วยถอดเสียงของแต่ละภาษา) ไม่ใช้โฆษณา ไม่ขาย และไม่เปิดให้ผู้ใช้อื่นเห็น",
        "เก็บในพื้นที่ส่วนตัวที่เข้าถึงได้เฉพาะผู้ดูแลระบบที่ตรวจคู่คำ ไม่เกิน 1 ปี",
        "คุณถอนความยินยอมได้ทุกเมื่อในหน้าตั้งค่า เมื่อถอน เราจะลบคู่ที่เก็บไว้ทั้งหมดของคุณทันที ไม่ยินยอมก็ยังแก้คำถอดเสียงได้ตามปกติ",
        "ผู้ใช้อายุต่ำกว่า 18 ปี หรือที่ยังไม่ได้ระบุอายุ ระบบจะไม่เก็บ",
      ],
      agree: "ยินยอมให้เก็บ",
    },
    en: {
      title: "Help improve transcription (optional)",
      body: [
        "When you correct the transcript of your own voice message, we keep that audio file, the original transcript and your correction together.",
        "They are used only to measure and improve AaiixZ Chat transcription (for example test sets and per-language vocabulary hints). Not used for ads, not sold and never shown to other users.",
        "Stored in private storage that only the administrators who review corrections can access, for up to 1 year.",
        "You can withdraw at any time in Settings; we then delete all of your stored pairs immediately. You can still correct transcripts without agreeing.",
        "Nothing is stored for users under 18 or users whose age is unknown.",
      ],
      agree: "I agree",
    },
  },
};

export const STT_PAIR_CONSENT_VERSION = "draft-2026-12-27-stt-aaiixz-chat";
/** ฉบับที่ต่างจากปัจจุบันแค่ชื่อแอป = คำยินยอมเดิมยังใช้ได้ ไม่ถามซ้ำ (Kelvin เลือกแบบ ก) · แถวเดิมเก็บเลขฉบับที่กดจริงไว้ */
const STT_PAIR_CONSENT_VALID = new Set([STT_PAIR_CONSENT_VERSION, "draft-2026-12-12-stt"]);
export const sttPairConsentOk = (version: string | null | undefined) => !!version && STT_PAIR_CONSENT_VALID.has(version);
export const sttPairConsent = () => STT_PAIR_CONSENT_TEXTS[STT_PAIR_CONSENT_VERSION];
/** ข้อความกฎหมายมีแค่ th/en → ภาษาอื่นใช้ en */
export const sttPairConsentFor = (locale: string) => (locale === "th" ? sttPairConsent().th : sttPairConsent().en);
