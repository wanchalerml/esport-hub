/** #icon-refresh-hint-chat: แถบ "มีไอคอนใหม่ ติดตั้งใหม่" เฉพาะแอปที่ติดตั้งไว้ (standalone) ก่อนไอคอนปัจจุบัน · Super Apps ไม่ขึ้น · 6 ภาษา */
import { describe, expect, it } from "vitest";
import { shouldShowIconHint } from "../src/lib/icon-hint";
import { ICON_V } from "../src/lib/icon-version";
import { locales } from "../src/i18n/dict";
import { loadLocale } from "../src/i18n/load";

describe("icon refresh hint", () => {
  const base = { standalone: true, superapp: false, seen: null as string | null, current: ICON_V };
  it("ติดตั้งไว้ก่อน (ไม่มีค่าที่จำ/ค่าเก่า) → ขึ้น · จำค่าปัจจุบันแล้ว → ไม่ขึ้น", () => {
    expect(shouldShowIconHint(base)).toBe(true);
    expect(shouldShowIconHint({ ...base, seen: "71b536b5" })).toBe(true);
    expect(shouldShowIconHint({ ...base, seen: ICON_V })).toBe(false);
  });
  it("เบราว์เซอร์ปกติ / Super Apps → ไม่ขึ้น", () => {
    expect(shouldShowIconHint({ ...base, standalone: false })).toBe(false);
    expect(shouldShowIconHint({ ...base, superapp: true })).toBe(false);
  });
  it("ข้อความครบ 6 ภาษา (หัว + วิธี Android/iPhone + ปิด)", async () => {
    for (const l of locales) {
      const h = (await loadLocale(l)).u.iconHint;
      for (const k of ["title", "android", "ios", "close"] as const) expect(h[k], `${l}.${k}`).toBeTruthy();
      expect(h.android, l).toContain("arena.aaiixz.com");
      expect(h.ios, l).toContain("Safari");
    }
  });
});
