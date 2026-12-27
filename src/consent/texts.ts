/**
 * ข้อความยินยอมของผู้ปกครอง — **ร่าง (DRAFT) ยังไม่ใช่ฉบับจริง** ต้องให้ทนายตรวจก่อนเปิดเบต้า (#esport-age ข้อ 7)
 * เปลี่ยนข้อความ = เพิ่มเวอร์ชันใหม่ แล้วชี้ CURRENT_CONSENT_VERSION ไปที่เวอร์ชันนั้น (เวอร์ชันเก่าเก็บไว้เป็นหลักฐาน)
 */
export interface ConsentText {
  version: string;
  draft: boolean;
  th: { title: string; body: string[]; agree: string; decline: string };
  en: { title: string; body: string[]; agree: string; decline: string };
}

export const CONSENT_TEXTS: Record<string, ConsentText> = {
  "draft-2026-12-01": {
    version: "draft-2026-12-01",
    draft: true,
    th: {
      title: "ความยินยอมของผู้ปกครองสำหรับการใช้ Esport Hub",
      body: [
        "บุตรหรือผู้อยู่ในปกครองของท่าน (อายุ 13–19 ปี) ขอสมัครใช้ Esport Hub ซึ่งเป็นแอปแชทชุมชนผู้เล่นเกม",
        "หากท่านยินยอม ผู้เยาว์จะใช้แชทในเซิร์ฟเวอร์ ส่งข้อความส่วนตัวกับคนที่อยู่เซิร์ฟเวอร์เดียวกัน และส่งรูปภาพได้ ระบบปิดการรับข้อความจากคนแปลกหน้าไว้เสมอสำหรับผู้ใช้อายุต่ำกว่า 18 ปี",
        "ข้อมูลที่เก็บ: อีเมล วันเกิด โซนประเทศ ชื่อผู้ใช้ ข้อความและรูปที่ส่ง และอีเมลของท่านพร้อมเวลาที่ท่านกดยินยอม",
        "ท่านถอนความยินยอมได้ทุกเมื่อจากลิงก์ในอีเมลยืนยันที่จะส่งให้หลังกดยินยอม บัญชีของผู้เยาว์จะถูกระงับทันที",
        "หากไม่ได้รับความยินยอมภายใน 14 วันนับจากสมัคร บัญชีและข้อมูลจะถูกลบ",
      ],
      agree: "ข้าพเจ้าเป็นผู้ปกครองและยินยอม",
      decline: "ไม่ยินยอม (ลบบัญชีนี้)",
    },
    en: {
      title: "Parental consent for Esport Hub",
      body: [
        "Your child or ward (aged 13–19) has asked to join Esport Hub, a community chat app for gamers.",
        "If you consent, they can chat in servers, send private messages to people who share a server with them, and share images. Messages from strangers are always off for users under 18.",
        "Data we keep: email, date of birth, country zone, username, messages and images they send, and your email with the time you gave consent.",
        "You can withdraw consent at any time from the link in the confirmation email we send after you agree. The account will be suspended immediately.",
        "If consent is not given within 14 days of sign-up, the account and its data will be deleted.",
      ],
      agree: "I am the parent or guardian and I consent",
      decline: "I do not consent (delete this account)",
    },
  },
  // เปลี่ยนชื่อแอปเป็น AaiixZ Arena (#esport-name) = เวอร์ชันใหม่ · เวอร์ชันเดิมเก็บไว้เป็นหลักฐาน
  "draft-2026-12-01-arena": {
    version: "draft-2026-12-01-arena",
    draft: true,
    th: {
      title: "ความยินยอมของผู้ปกครองสำหรับการใช้ AaiixZ Arena",
      body: [
        "บุตรหรือผู้อยู่ในปกครองของท่าน (อายุ 13–19 ปี) ขอสมัครใช้ AaiixZ Arena ซึ่งเป็นแอปแชทชุมชนผู้เล่นเกม",
        "หากท่านยินยอม ผู้เยาว์จะใช้แชทในเซิร์ฟเวอร์ ส่งข้อความส่วนตัวกับคนที่อยู่เซิร์ฟเวอร์เดียวกัน และส่งรูปภาพได้ ระบบปิดการรับข้อความจากคนแปลกหน้าไว้เสมอสำหรับผู้ใช้อายุต่ำกว่า 18 ปี",
        "ข้อมูลที่เก็บ: อีเมล วันเกิด โซนประเทศ ชื่อผู้ใช้ ข้อความและรูปที่ส่ง และอีเมลของท่านพร้อมเวลาที่ท่านกดยินยอม",
        "ท่านถอนความยินยอมได้ทุกเมื่อจากลิงก์ในอีเมลยืนยันที่จะส่งให้หลังกดยินยอม บัญชีของผู้เยาว์จะถูกระงับทันที",
        "หากไม่ได้รับความยินยอมภายใน 14 วันนับจากสมัคร บัญชีและข้อมูลจะถูกลบ",
      ],
      agree: "ข้าพเจ้าเป็นผู้ปกครองและยินยอม",
      decline: "ไม่ยินยอม (ลบบัญชีนี้)",
    },
    en: {
      title: "Parental consent for AaiixZ Arena",
      body: [
        "Your child or ward (aged 13–19) has asked to join AaiixZ Arena, a community chat app for gamers.",
        "If you consent, they can chat in servers, send private messages to people who share a server with them, and share images. Messages from strangers are always off for users under 18.",
        "Data we keep: email, date of birth, country zone, username, messages and images they send, and your email with the time you gave consent.",
        "You can withdraw consent at any time from the link in the confirmation email we send after you agree. The account will be suspended immediately.",
        "If consent is not given within 14 days of sign-up, the account and its data will be deleted.",
      ],
      agree: "I am the parent or guardian and I consent",
      decline: "I do not consent (delete this account)",
    },
  },
  // เปลี่ยนชื่อแอปเป็น AaiixZ Chat (#brand-aaiixz-chat · Kelvin 27 ธ.ค.) = เวอร์ชันใหม่ เปลี่ยนแค่ชื่อแอป · เวอร์ชันเดิมเก็บไว้เป็นหลักฐาน
  "draft-2026-12-27-aaiixz-chat": {
    version: "draft-2026-12-27-aaiixz-chat",
    draft: true,
    th: {
      title: "ความยินยอมของผู้ปกครองสำหรับการใช้ AaiixZ Chat",
      body: [
        "บุตรหรือผู้อยู่ในปกครองของท่าน (อายุ 13–19 ปี) ขอสมัครใช้ AaiixZ Chat ซึ่งเป็นแอปแชทชุมชนผู้เล่นเกม",
        "หากท่านยินยอม ผู้เยาว์จะใช้แชทในเซิร์ฟเวอร์ ส่งข้อความส่วนตัวกับคนที่อยู่เซิร์ฟเวอร์เดียวกัน และส่งรูปภาพได้ ระบบปิดการรับข้อความจากคนแปลกหน้าไว้เสมอสำหรับผู้ใช้อายุต่ำกว่า 18 ปี",
        "ข้อมูลที่เก็บ: อีเมล วันเกิด โซนประเทศ ชื่อผู้ใช้ ข้อความและรูปที่ส่ง และอีเมลของท่านพร้อมเวลาที่ท่านกดยินยอม",
        "ท่านถอนความยินยอมได้ทุกเมื่อจากลิงก์ในอีเมลยืนยันที่จะส่งให้หลังกดยินยอม บัญชีของผู้เยาว์จะถูกระงับทันที",
        "หากไม่ได้รับความยินยอมภายใน 14 วันนับจากสมัคร บัญชีและข้อมูลจะถูกลบ",
      ],
      agree: "ข้าพเจ้าเป็นผู้ปกครองและยินยอม",
      decline: "ไม่ยินยอม (ลบบัญชีนี้)",
    },
    en: {
      title: "Parental consent for AaiixZ Chat",
      body: [
        "Your child or ward (aged 13–19) has asked to join AaiixZ Chat, a community chat app for gamers.",
        "If you consent, they can chat in servers, send private messages to people who share a server with them, and share images. Messages from strangers are always off for users under 18.",
        "Data we keep: email, date of birth, country zone, username, messages and images they send, and your email with the time you gave consent.",
        "You can withdraw consent at any time from the link in the confirmation email we send after you agree. The account will be suspended immediately.",
        "If consent is not given within 14 days of sign-up, the account and its data will be deleted.",
      ],
      agree: "I am the parent or guardian and I consent",
      decline: "I do not consent (delete this account)",
    },
  },
};

export const CURRENT_CONSENT_VERSION = "draft-2026-12-27-aaiixz-chat";
export const currentConsent = () => CONSENT_TEXTS[CURRENT_CONSENT_VERSION];
