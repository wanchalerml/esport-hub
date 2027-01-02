/** #call-audio-output: เลือกอุปกรณ์เสียงออก (ฟังก์ชันล้วน ไม่แตะ DOM — ทดสอบใน unit ได้) · ใช้ผ่าน audio-output.ts */
export type OutKind = "speaker" | "earpiece" | "bluetooth" | "wired" | "default" | "other";
export interface OutDevice {
  id: string;
  label: string;
  kind: OutKind;
}
/** จัดประเภทจากชื่ออุปกรณ์ (ชื่อจริงอ่านได้หลังอนุญาตไมค์แล้วเท่านั้น) */
export function classify(d: { deviceId: string; label: string }): OutKind {
  const l = d.label.toLowerCase();
  if (d.deviceId === "default" || d.deviceId === "" || d.deviceId === "communications") return "default";
  if (/bluetooth|airpods|buds|hands-?free|\bbt\b|a2dp|hfp/.test(l)) return "bluetooth";
  if (/earpiece|receiver|handset|หูโทรศัพท์|ลำโพงหู/.test(l)) return "earpiece";
  if (/headphone|headset|earphone|wired|usb|หูฟัง/.test(l)) return "wired";
  if (/speaker|ลำโพง/.test(l)) return "speaker";
  return "other";
}

/** ไมค์ "อุปกรณ์สื่อสาร" ของ Chromium Android (ชื่ออังกฤษคงที่ในซอร์ส CommunicationDeviceSelector.DEVICE_NAMES) */
const ROUTE_NAMES: Record<string, OutKind> = {
  speakerphone: "speaker",
  "headset earpiece": "earpiece",
  "wired headset": "wired",
  "bluetooth headset": "bluetooth",
  "usb audio": "wired",
};
export function routeKind(label: string): OutKind | null {
  return ROUTE_NAMES[label.trim().toLowerCase()] ?? null;
}

/** อุปกรณ์ส่วนตัวที่ควรใช้เมื่อไม่ใช่ลำโพง: บลูทูธ > หูฟังมีสาย > หูฟังโทรศัพท์ */
export function privateOf(devs: OutDevice[]): OutDevice | undefined {
  return devs.find((d) => d.kind === "bluetooth") ?? devs.find((d) => d.kind === "wired") ?? devs.find((d) => d.kind === "earpiece");
}
/** คู่ลำโพง/ส่วนตัว — มีครบ = ปุ่มเดียวสลับได้ทันที */
export function speakerPair(devs: OutDevice[]): { speaker: OutDevice; other: OutDevice } | null {
  const sp = devs.find((d) => d.kind === "speaker");
  const pv = privateOf(devs);
  return sp && pv ? { speaker: sp, other: pv } : null;
}

/** หูฟังที่ผู้ใช้ต่อเอง: บลูทูธ > มีสาย */
export const extOf = (devs: OutDevice[]) => devs.find((d) => d.kind === "bluetooth") ?? devs.find((d) => d.kind === "wired");

/**
 * อุปกรณ์เริ่มต้นของสาย (#call-out-default · Kelvin 2 ม.ค. 2570): เลือกไว้ตอนสายเข้า > หูฟังที่ต่ออยู่ > ลำโพง — เหมือนกันทั้งสายเสียงและวิดีโอ โทรออกและรับสาย
 * pref = ค่าที่จำไว้ (คอมที่มีหลายอุปกรณ์) · "แนบหู" ที่จำไว้ไม่ใช้กับสายใหม่ · เลือกแนบหูแต่เครื่องไม่มีทางแนบหู = ลำโพง
 */
export function pickStart(devs: OutDevice[], next: boolean | null, pref: OutKind | null): OutDevice | undefined {
  const sp = devs.find((d) => d.kind === "speaker");
  if (next !== null) return next ? sp : (privateOf(devs) ?? sp);
  return extOf(devs) ?? (pref && pref !== "earpiece" ? devs.find((d) => d.kind === pref) : undefined) ?? sp;
}

