import type { IconName } from "@/lib/icon-data";
import type { UI } from "@/i18n/ui";

/** ไอคอนในข้อความคู่มือ (#esport-ui-icons): `{phone}` ในข้อความ → แสดงไอคอนเดียวกับปุ่มจริง · alt ของรูปใช้ชื่อปุ่ม 5 ภาษา */
type StrKey = { [K in keyof UI]: UI[K] extends string ? K : never }[keyof UI];

export const GUIDE_ICON_LABEL: Partial<Record<IconName, StrKey>> = {
  smile: "stickers",
  camera: "attach",
  "square-pen": "newChat",
  ellipsis: "moreActions",
  phone: "callAudio",
  video: "callVideo",
  "volume-2": "voiceRoom",
};

export const GUIDE_TOKEN = /\{([a-z0-9-]+)\}/g;

/** แยกข้อความเป็นส่วน ๆ: string หรือชื่อไอคอน */
export function splitGuide(text: string): (string | { icon: IconName })[] {
  const out: (string | { icon: IconName })[] = [];
  let last = 0;
  for (const m of text.matchAll(GUIDE_TOKEN)) {
    const name = m[1] as IconName;
    if (!(name in GUIDE_ICON_LABEL)) continue;
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ icon: name });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** ข้อความล้วน (สำหรับ alt): แทนไอคอนด้วยชื่อปุ่มในภาษานั้น */
export function guidePlain(text: string, u: UI): string {
  return splitGuide(text)
    .map((p) => (typeof p === "string" ? p : `"${u[GUIDE_ICON_LABEL[p.icon]!]}"`))
    .join("");
}
