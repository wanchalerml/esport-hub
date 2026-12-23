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

/** อุปกรณ์เริ่มต้นของสาย: เลือกไว้ตอนสายเข้า > หูฟังบลูทูธ/มีสายที่ต่ออยู่ (แบบโทรศัพท์) > ค่าที่จำไว้ > วิดีโอ = ลำโพง · เสียง = หูฟังโทรศัพท์ */
export function pickStart(devs: OutDevice[], video: boolean, next: boolean | null, pref: OutKind | null): OutDevice | undefined {
  if (next !== null) return next ? devs.find((d) => d.kind === "speaker") : privateOf(devs);
  const ext = devs.find((d) => d.kind === "bluetooth") ?? devs.find((d) => d.kind === "wired");
  if (ext) return ext;
  const want: OutKind = pref && devs.some((d) => d.kind === pref) ? pref : video ? "speaker" : "earpiece";
  return devs.find((d) => d.kind === want) ?? (want === "earpiece" ? privateOf(devs) : undefined);
}

