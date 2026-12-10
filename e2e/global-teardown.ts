/**
 * #e2e-account-cleanup (Kelvin 17:35 · #ไอเดียล้ำหน้า): หลัง e2e แต่ละรอบ ลบบัญชีทดสอบ + ล้างตัวนับสมัคร
 * เฉพาะ D1 ของเซิร์ฟเวอร์ e2e (.e2e/d1) — ไม่แตะ preview/production (ดู local-d1.ts)
 * ลบแบบเดียวกับ deleteAccount: เซิร์ฟเวอร์ที่เป็นเจ้าของ + media_tokens + email_tokens + users (ที่เหลือ ON DELETE CASCADE)
 */
import { E2E_USERS, localSql } from "./local-d1";

export default async function teardown() {
  try {
    const before = localSql<{ n: number }>(`SELECT count(*) AS n FROM (${E2E_USERS})`)[0][0].n;
    localSql(
      [
        `DELETE FROM servers WHERE owner_id IN (${E2E_USERS})`,
        `DELETE FROM media_tokens WHERE author_id IN (${E2E_USERS})`,
        "DELETE FROM email_tokens WHERE email LIKE '%@example.com' OR email LIKE '%@preview.invalid'",
        `DELETE FROM users WHERE id IN (${E2E_USERS})`,
        "DELETE FROM signup_ips",
      ].join("; "),
    );
    const left = localSql<{ u: number; s: number }>(`SELECT (SELECT count(*) FROM (${E2E_USERS})) AS u, (SELECT count(*) FROM signup_ips) AS s`)[0][0];
    console.log(`e2e cleanup: ลบบัญชีทดสอบ ${before} → เหลือ ${left.u} · ตัวนับสมัคร ${left.s}`);
    if (left.u || left.s) throw new Error(`e2e cleanup ไม่ครบ: บัญชี ${left.u} · ตัวนับ ${left.s}`);
  } catch (e) {
    // ลบไม่ได้ไม่ทำให้ผลเทสต์เปลี่ยน แต่ต้องเห็นใน log
    console.error(`e2e cleanup ล้มเหลว: ${String(e instanceof Error ? e.message : e).split("\n")[0]}`);
    process.exitCode = 1;
  }
}
