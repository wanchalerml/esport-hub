/** #room-header-fit: สถานะหัวห้องแบบคำสั้น (ไม่มี … · ตัวเลข+หน่วยครบ) ทุกภาษา */
import { describe, expect, it } from "vitest";
import { groupStatus, peerStatus, shortAgo } from "../src/lib/room-status";
import { locales } from "../src/i18n/dict";
import { loadLocale } from "../src/i18n/load";

const NOW = Date.UTC(2026, 11, 11, 3, 0, 0);
describe("shortAgo / สถานะหัวห้อง", () => {
  const th = { min: "{n} นาที", hour: "{n} ชม.", day: "{n} วัน" };
  it("ปัดลง · ต่ำสุด 1 นาที · ชม./วัน", () => {
    expect(shortAgo(NOW - 5_000, NOW, th)).toBe("1 นาที");
    expect(shortAgo(NOW - 59 * 60_000 - 59_000, NOW, th)).toBe("59 นาที");
    expect(shortAgo(NOW - 3 * 3_600_000, NOW, th)).toBe("3 ชม.");
    expect(shortAgo(NOW - 2 * 86_400_000 - 5, NOW, th)).toBe("2 วัน");
    expect(shortAgo(NOW + 10_000, NOW, th)).toBe("1 นาที"); // นาฬิกาเครื่องเพี้ยน
  });
  for (const l of locales) {
    it(`${l}: ข้อความครบ ไม่มี … · กลุ่มมีทั้ง N และ M`, async () => {
      const { u } = await loadLocale(l);
      const seen = peerStatus({ ...u.roomHead, onlineNow: u.onlineNow }, false, NOW - 12 * 60_000, NOW)!;
      expect(seen.text).toContain("12");
      expect(seen.text).not.toContain("…");
      expect(seen.kind === "text" && seen.compact).toContain("12");
      expect(peerStatus({ ...u.roomHead, onlineNow: u.onlineNow }, true, null, NOW)).toEqual({ kind: "online", text: u.onlineNow });
      expect(peerStatus({ ...u.roomHead, onlineNow: u.onlineNow }, false, null, NOW)).toBeNull();
      const g = groupStatus(u.roomHead, 7, 3);
      expect(g.text).toMatch(/7/);
      expect(g.text).toMatch(/3/);
      expect(g.text).not.toMatch(/\{[nm]\}/);
    });
  }
});
