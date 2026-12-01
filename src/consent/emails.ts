/**
 * อีเมลถึงผู้ปกครอง — **ร่าง รอทนายตรวจ** · แยกเป็นฟังก์ชันบริสุทธิ์เพื่อให้ docs/legal-review-pack.md ดึงข้อความคำต่อคำได้
 * (ถ้อยคำเดิมจาก services/consent.ts ไม่ได้แก้)
 */
export function parentRequestEmail(p: { who: string; version: string; link: string; deadline: string }) {
  return {
    subject: "ขอความยินยอมผู้ปกครอง — AaiixZ Arena / Parental consent request",
    text:
      `${p.who} ขอให้ท่านยินยอมการใช้ AaiixZ Arena (ร่างข้อความยินยอม ${p.version})\n` +
      `${p.who} asked for your consent to use AaiixZ Arena.\n\n${p.link}\n\n` +
      `หากไม่ได้รับความยินยอมภายใน ${p.deadline} บัญชีจะถูกลบ / The account will be deleted if consent is not given by ${p.deadline}.\n` +
      `หากท่านไม่รู้จักผู้ขอ ไม่ต้องทำอะไร / If you don't know this person, ignore this email.`,
  };
}

export function consentConfirmedEmail(p: { version: string; at: string; link: string }) {
  return {
    subject: "ยืนยันความยินยอม — AaiixZ Arena / Consent confirmed",
    text:
      `ท่านให้ความยินยอมแล้ว (ข้อความเวอร์ชัน ${p.version}) เมื่อ ${p.at}\n` +
      `You gave consent (text version ${p.version}) at ${p.at}.\n\n` +
      `ถอนความยินยอมได้ทุกเมื่อ (บัญชีจะถูกระงับทันที) / Withdraw at any time (the account is suspended immediately):\n${p.link}`,
  };
}
