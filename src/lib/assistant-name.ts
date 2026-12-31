/**
 * #ai-name (issue #262): ชื่อเริ่มต้นของผู้ช่วย AI สำหรับคนที่ยังไม่ตั้งชื่อเอง (ชื่อที่ตั้งแล้วอยู่ใน ai_assistant_prefs.name ไม่เปลี่ยน)
 * ฟังก์ชันล้วน ใช้ได้ทั้งเซิร์ฟเวอร์และหน้าเว็บ · ชื่อแอดมิน/persona ใน D1 ไม่เกี่ยว
 */
const NAMES: Record<string, string> = { th: "น้อง AaiixZ", lo: "ນ້ອງ AaiixZ" };
export const defaultAssistantName = (locale?: string | null): string => NAMES[locale ?? "th"] ?? "AaiixZ";
/** ผู้ใช้พิมพ์ชื่อเริ่มต้นเอง (ภาษาไหนก็ได้) = กลับไปใช้ชื่อเริ่มต้น */
export const isDefaultAssistantName = (name: string): boolean => ["AaiixZ", ...Object.values(NAMES)].some((n) => n.toLowerCase() === name.toLowerCase());
/** เสียงอ่านไทย: AaiixZ = อิ๊กซี่ (เฉพาะข้อความที่ส่งไปพูด ไม่แตะคำบนจอ) */
export const spokenNames = (text: string): string => (/[\u0E01-\u0E5B]/.test(text) ? text.replace(/(น้อง )?AaiixZ/gi, (_, n) => (n ? "น้องอิ๊กซี่" : "อิ๊กซี่")) : text);
