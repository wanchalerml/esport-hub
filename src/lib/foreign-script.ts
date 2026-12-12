/**
 * สคริปต์ที่ไม่ใช่ของแอป (เช่น Cloudflare Web Analytics ที่ zone แทรกเอง = static.cloudflareinsights.com)
 * error ของมันไม่ใช่บั๊กแชท → ไม่นับ (เหมือนฝั่ง superapp) · ไฟล์อื่นทั้งหมด (รวม nav.js ของ shell) = นับตามเดิม
 */
export function isForeignScript(file?: string | null): boolean {
  if (!file || !/^https?:\/\//.test(file)) return false;
  try {
    const u = new URL(file);
    return /(^|\.)cloudflareinsights\.com$/.test(u.hostname);
  } catch {
    return false;
  }
}
