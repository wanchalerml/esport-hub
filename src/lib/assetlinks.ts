/**
 * #chat-domain (issue 283): /.well-known/assetlinks.json ของ arena + chat (App Links ของแอป Android com.aaiixz.arena)
 * ลายนิ้วมือ = var ANDROID_CERT_SHA256 ชุดเดียวกับที่ app.aaiixz.com แสดง (ค่าสาธารณะ ไม่ใช่ secret) · smoke หลัง deploy เทียบสองฝั่ง
 */
export const ASSETLINKS_PATH = "/.well-known/assetlinks.json";
const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** ตอบ 200 application/json ไม่ redirect · ไม่ตั้งค่า/ผิดรูป = null (ผู้เรียกตอบ 404) */
export function assetLinks(certs: string | undefined): Response | null {
  const fps = (certs ?? "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => FP.test(s));
  if (!fps.length) return null;
  return new Response(JSON.stringify([{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.aaiixz.arena", sha256_cert_fingerprints: fps } }]), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
