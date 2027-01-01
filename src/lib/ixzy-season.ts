/**
 * #ixzy-season (issue #272): ชุดเทศกาลของอิ๊กซี่ — ปฏิทินเดียวกับสติกเกอร์เทศกาล (src/stickers/festivals.ts) + ฮาโลวีน (ไม่มีสติกเกอร์)
 * ซ้อนกัน = ตัวที่วันจริงใกล้กว่า (25 ธ.ค. = คริสต์มาส) · ลอยกระทงขึ้นเองเมื่อมีวันทางการในปฏิทินสติกเกอร์ ห้ามเดา
 */
import { festivalSpans } from "@/stickers/festivals";
import type { EyeMode } from "@/components/RobotAvatar";

export const SEASONS = ["newyear", "cny", "love", "songkran", "halloween", "xmas", "loykrathong"] as const;
export type Season = (typeof SEASONS)[number];
const BY_FESTIVAL: Record<string, Season> = { newyear: "newyear", lunar: "cny", love: "love", songkran: "songkran", pimailao: "songkran", xmas: "xmas", loykrathong: "loykrathong" };
const HALLOWEEN: [string, number, number, number][] = [["halloween", 10, 31, 31]];

export function ixzySeason(now: number): Season | null {
  const near = festivalSpans(now, HALLOWEEN)
    .map(({ id, away }) => ({ season: id === "halloween" ? ("halloween" as const) : BY_FESTIVAL[id.replace("stk-3d-festival-", "")], away }))
    .filter((x) => x.season)
    .sort((x, y) => x.away - y.away);
  return near[0]?.season ?? null;
}

/** พลุและหัวใจไม่เข้ากับหน้าขอโทษ/หลับ */
export const seasonHidden = (s: Season, eye: EyeMode): boolean => (s === "newyear" || s === "love") && (eye === "sorry" || eye === "sleep");
