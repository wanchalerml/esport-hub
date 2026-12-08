import type { UI } from "@/i18n/ui";

/**
 * #arena-no-age-step-ก (Kelvin 8 ธ.ค.): ไม่ถามวันเกิดแล้ว — ใต้ปุ่มเข้าสู่ระบบทุกหน้า (รวมหน้าที่มาจากลิงก์เชิญ) บอกว่า
 * การเข้าใช้ = ยืนยันอายุ 13+ (ต่ำกว่า 20 ได้รับความยินยอมผู้ปกครองแล้ว) + ยอมรับข้อกำหนด/นโยบายความเป็นส่วนตัว (ลิงก์เดิม)
 */
export function AgeConfirmLine({ u }: { u: UI }) {
  const parts = u.loginAgeLine.split(/(\{terms\}|\{privacy\})/);
  return (
    <p className="help age-line" data-testid="age-line" style={{ margin: 0 }}>
      {parts.map((p, i) =>
        p === "{terms}" ? <a key={i} href="/chat/terms" target="_blank">{u.terms}</a>
        : p === "{privacy}" ? <a key={i} href="/chat/privacy" target="_blank">{u.privacy}</a>
        : p,
      )}
    </p>
  );
}
