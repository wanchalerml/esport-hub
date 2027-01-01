/**
 * #ixzy-voice (issue #272): เสียงของน้อง AaiixZ = เด็กผู้ชายการ์ตูน (Kelvin เลือก 1 ม.ค. 2570) · ปรับเสียงแก้ที่ VOICE ที่เดียว
 * ค่าเป็นค่าที่คำนวณ ยังไม่มีใครฟังบนเครื่องจริง · เครื่องที่ไม่รองรับ pitch = พูดเสียงเดิม ห้ามเงียบ
 */
import { spokenNames } from "./assistant-name";

export const VOICE = {
  /** เสียงเบราว์เซอร์/แอป: เสียงผู้หญิงหรือไม่รู้เพศ */
  pitch: 1.4,
  /** มีแต่เสียงผู้ชาย (เช่น Niwat) */
  malePitch: 1.9,
  rate: 1.08,
  /** ไฟล์ MeloTTS (en zh ko): เร่งแล้วปล่อยให้เสียงสูงขึ้นตาม */
  fileRate: 1.15,
};
export type VoiceStyle = "cartoon" | "normal";
/** เรื่องที่ต้องพูดเสียงปกติ: ความปลอดภัย/ทำร้ายตัวเอง · ส่งต่อแอดมิน · กฎหมาย บัญชี เงิน · เตือน */
const SERIOUS =
  /\b(1323|191|1195|12356|109)\b|ทำร้ายตัวเอง|ฆ่าตัวตาย|สายด่วน|ปลอดภัย|อันตราย|แอดมิน|กฎหมาย|ข้อกำหนด|นโยบาย|บัญชี|รหัสผ่าน|คืนเงิน|โอนเงิน|จ่ายเงิน|ชำระเงิน|ขอโทษ|เสียใจด้วย|suicid|self-harm|hotline|emergency|human admin|legal|\blaw|terms of|privacy policy|password|your account|refund|payment|sorry|自杀|自残|热线|管理员|法律|账号|账户|密码|退款|付款|抱歉|자살|자해|상담 전화|관리자|법률|계정|비밀번호|환불|결제|죄송|ຂ້າຕົວຕາຍ|ແອດມິນ|ກົດໝາຍ|ບັນຊີ|ລະຫັດຜ່ານ|ຂໍໂທດ|tự tử|đường dây nóng|quản trị viên|pháp luật|tài khoản|mật khẩu|hoàn tiền|thanh toán|xin lỗi/i;
export const isSerious = (text: string, emotion?: string | null): boolean => emotion === "sorry" || SERIOUS.test(text);

/** ข้อความที่ส่งไปพูด: AaiixZ → อิ๊กซี่ · ค้าบบบ → ค้าบ (คำบรรยายยังเป็นคำเดิม) */
export const spokenText = (text: string): string => spokenNames(text).replace(/ค้าบ{2,}/g, "ค้าบ");

type V = { lang: string; name: string };
const MALE = /niwat|pattara|(^|[^e])male|ผู้ชาย|\b(david|mark|daniel|alex|fred|kangkang|yunyang|yunxi|injoon|namminh|chanthavong)\b/i;
const FEMALE = /kanya|premwadee|achara|narisa|female|ผู้หญิง|google/i;
export function pickVoice<T extends V>(voices: readonly T[], code: string, style: VoiceStyle): { voice: T | undefined; pitch: number; rate: number } {
  const own = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(code.slice(0, 2).toLowerCase()));
  if (style === "normal") return { voice: own[0], pitch: 1, rate: 1 };
  const score = (v: T) => (MALE.test(v.name) ? 2 : FEMALE.test(v.name) ? 0 : 1);
  const voice = [...own].sort((a, b) => score(a) - score(b))[0];
  return { voice, pitch: voice && score(voice) === 2 ? VOICE.malePitch : VOICE.pitch, rate: VOICE.rate };
}
